"""SSE falando ASGI direto: o transporte do httpx só entrega a resposta depois que ela termina."""

import asyncio
from contextlib import asynccontextmanager
from dataclasses import dataclass, field, replace
from typing import TYPE_CHECKING, Final, cast
from uuid import uuid4, uuid7

import pytest
from starlette.datastructures import Headers

from app.api.order_events import OrderEventsResponse
from app.domain.models import OrderStatus, PaymentEventKind
from tests.factories import PaymentEventFactory, PlaceOrderFactory

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator

    from starlette.types import ASGIApp, Message

    from app.application.checkout import PlacedOrder
    from tests.conftest import World

pytestmark = pytest.mark.anyio

PENDING: Final = 'event: status\ndata: {"status":"pending"}\n\n'
PAID: Final = 'event: status\ndata: {"status":"paid"}\n\n'


@dataclass
class Stream:
    """Uma conexão aberta: guarda o que chegou e deixa o teste desligar."""

    start: Message = field(default_factory=dict[str, object])
    chunks: asyncio.Queue[str] = field(default_factory=asyncio.Queue)
    gone: asyncio.Event = field(default_factory=asyncio.Event)
    finished: asyncio.Event = field(default_factory=asyncio.Event)

    async def receive(self) -> Message:
        _ = await self.gone.wait()
        return {"type": "http.disconnect"}

    async def send(self, message: Message) -> None:
        if message["type"] == "http.response.start":
            self.start = message
            return
        if chunk := cast("bytes", message["body"]):
            self.chunks.put_nowait(chunk.decode())
        if not message.get("more_body", False):
            self.finished.set()

    @property
    def headers(self) -> Headers:
        return Headers(raw=cast("list[tuple[bytes, bytes]]", self.start["headers"]))

    async def next(self) -> str:
        async with asyncio.timeout(5):
            return await self.chunks.get()

    async def ended(self) -> None:
        async with asyncio.timeout(5):
            _ = await self.finished.wait()


@asynccontextmanager
async def _open(app: ASGIApp, placed: PlacedOrder, *, token: str | None = None) -> AsyncGenerator[Stream]:
    stream = Stream()
    scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": f"/api/orders/{placed.order.id}/events",
        "raw_path": b"",
        "query_string": b"",
        "root_path": "",
        "headers": [(b"cookie", f"order_token={token or placed.token}".encode())],
        "client": ("203.0.113.7", 50000),
        "server": ("testserver", 80),
    }

    async def serve() -> None:
        await app(scope, stream.receive, stream.send)

    task = asyncio.create_task(serve())
    try:
        yield stream
    finally:
        stream.gone.set()
        async with asyncio.timeout(5):
            await task


async def _place(world: World) -> PlacedOrder:
    return await world.checkout.place_order(PlaceOrderFactory.build(), idempotency_key=uuid4(), client_ip="::1")


async def test_stream_follows_the_order_until_paid(world: World) -> None:
    placed = await _place(world)
    async with _open(world.app, placed) as stream:
        assert await stream.next() == PENDING
        assert stream.start["status"] == 200
        assert stream.headers["content-type"].startswith("text/event-stream")
        assert stream.headers["cache-control"] == "no-store"
        assert stream.headers["x-accel-buffering"] == "no"
        assert stream.headers["x-request-id"]
        ignored = PaymentEventFactory.build(order_id=placed.order.id, kind=PaymentEventKind.IGNORED)
        assert await world.payment_events.handle(ignored) is None
        paid = PaymentEventFactory.build(order_id=placed.order.id)
        assert await world.payment_events.handle(paid) is OrderStatus.PAID
        assert await stream.next() == PAID
        await stream.ended()
    assert stream.chunks.empty()


async def test_final_orders_get_one_event(world: World) -> None:
    placed = await _place(world)
    _ = await world.payment_events.handle(PaymentEventFactory.build(order_id=placed.order.id))
    async with _open(world.app, placed) as stream:
        assert await stream.next() == PAID
    assert stream.finished.is_set()


async def test_stream_needs_the_cookie(world: World) -> None:
    placed = await _place(world)
    async with _open(world.app, placed, token="errado") as stream:
        assert '"type":"urn:pokemart:error:not-found"' in await stream.next()
    assert stream.start["status"] == 404


async def test_pings_and_the_time_limit(world: World) -> None:
    placed = await _place(world)
    streams = replace(world.streams, ping_seconds=0.02, max_seconds=0.07)
    app = OrderEventsResponse(streams, placed.order.id, client_ip="192.0.2.1")
    async with _open(app, placed) as stream:
        assert await stream.next() == PENDING
        assert await stream.next() == ": ping\n\n"
        await stream.ended()


async def test_a_change_seen_only_by_the_database_still_arrives(world: World) -> None:
    """Outro processo pode ter gravado a mudança: a leitura de cada ping cobre um aviso perdido."""
    placed = await _place(world)
    app = OrderEventsResponse(replace(world.streams, ping_seconds=0.02), placed.order.id, client_ip="192.0.2.1")
    async with _open(app, placed) as stream:
        assert await stream.next() == PENDING
        async with world.database.transaction() as connection:
            _ = await connection.execute("UPDATE orders SET status = 'expired'")
        received = await stream.next()
        while received == ": ping\n\n":
            received = await stream.next()
        assert '"status":"expired"' in received


async def test_disconnect_frees_the_slot(world: World) -> None:
    placed = await _place(world)
    async with _open(world.app, placed) as first, _open(world.app, placed) as second:
        assert await first.next() == await second.next() == PENDING
        async with _open(world.app, placed) as refused:
            assert '"type":"urn:pokemart:error:rate-limited"' in await refused.next()
        assert refused.start["status"] == 429
        assert refused.headers["retry-after"]
    async with _open(world.app, placed) as again:
        assert await again.next() == PENDING


async def test_shutdown_ends_open_streams(world: World) -> None:
    placed = await _place(world)
    async with _open(world.app, placed) as stream:
        assert await stream.next() == PENDING
        world.signals.close()
        await stream.ended()


async def test_storage_failure_ends_the_stream(world: World) -> None:
    placed = await _place(world)
    async with _open(world.app, placed) as stream:
        assert await stream.next() == PENDING
        await world.database.close()
        world.signals.notify(placed.order.id)
        await stream.ended()


async def test_unknown_order(world: World) -> None:
    placed = await _place(world)
    missing = replace(placed, order=placed.order.model_copy(update={"id": uuid7()}))
    async with _open(world.app, missing) as stream:
        assert "not-found" in await stream.next()
