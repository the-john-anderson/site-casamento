"""Peças comuns da suíte adversarial."""

import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import TYPE_CHECKING, Final, override
from uuid import UUID, uuid4

from pydantic import TypeAdapter

from app.application.email_worker import EmailOutboxWorker
from app.domain.models import Charge, EmailMessage, Order, OrderId, PaymentCapabilities, PlaceOrder
from app.infra.db.rows import fetch_all
from app.infra.email.composer import ThemedEmailComposer
from app.infra.payments.mock import MockPaymentGateway
from tests.factories import PlaceOrderFactory, pix_payload

if TYPE_CHECKING:
    from collections.abc import Awaitable, Callable

    import httpx
    from starlette.types import ASGIApp, Message

    from app.domain.ports import EmailOutbox
    from tests.conftest import World

PROBLEM: Final = "application/problem+json"
JSON: Final = "application/json"

type Hook = Callable[[Order], Awaitable[None]]

_objects: TypeAdapter[dict[str, object]] = TypeAdapter(dict[str, object])


def as_object(response: httpx.Response) -> dict[str, object]:
    return _objects.validate_json(response.content)


def assert_problem(response: httpx.Response, status: int, slug: str) -> dict[str, object]:
    assert response.status_code == status, response.text
    assert response.headers["content-type"] == PROBLEM
    problem = as_object(response)
    assert problem["type"] == f"urn:pokemart:error:{slug}"
    assert problem["status"] == status
    assert problem["request_id"] == response.headers["x-request-id"]
    return problem


def order_id_of(response: httpx.Response) -> OrderId:
    match = re.search(r'"id":"([0-9a-f-]{36})"', response.text)
    assert match, response.text
    return OrderId(UUID(match[1]))


def order_token_of(response: httpx.Response) -> str:
    match = re.match(r"order_token=([^;]+)", response.headers["set-cookie"])
    assert match
    return match[1]


async def place(world: World, command: PlaceOrder | None = None, *, key: UUID | None = None) -> Order:
    placed = await world.checkout.place_order(
        command or PlaceOrderFactory.build(), idempotency_key=key or uuid4(), client_ip="203.0.113.7"
    )
    return placed.order


async def next_email_at(world: World) -> datetime | None:
    """Quando vence o próximo e-mail da fila; `None` se não sobrou nenhum por enviar."""
    async with world.database.read() as connection:
        rows = await fetch_all(
            connection, "SELECT min(next_attempt_at) AS due FROM email_outbox WHERE status = 'pending'", {}
        )
    due = rows[0]["due"]
    return None if due is None else datetime.fromisoformat(str(due))


@dataclass
class MailRecorder:
    """Guarda o que sairia por e-mail. `on_send` deixa o teste agir enquanto a mensagem está saindo."""

    on_send: Callable[[EmailMessage], Awaitable[None]] | None = None
    sent: list[EmailMessage] = field(default_factory=list)

    async def send(self, message: EmailMessage) -> None:
        if self.on_send is not None:
            await self.on_send(message)
        self.sent.append(message)


def mail_worker(world: World, recorder: MailRecorder, *, outbox: EmailOutbox | None = None) -> EmailOutboxWorker:
    """Monta a fila com os textos de verdade; só o envio é simulado."""
    return EmailOutboxWorker(
        outbox=outbox or world.outbox,
        orders=world.orders,
        composer=ThemedEmailComposer(couple_emails=("john@example.com",)),
        service=recorder,
        order_locks=world.order_locks,
    )


@dataclass
class ScriptedGateway(MockPaymentGateway):
    """Gateway mock que conta as tentativas e deixa o teste agir antes de cada cobrança ou consulta."""

    limits: PaymentCapabilities
    before_charge: Hook | None = None
    before_find: Hook | None = None
    attempts: list[OrderId] = field(default_factory=list)

    def __post_init__(self) -> None:
        super().__init__(self.limits)

    @override
    async def create_charge(self, order: Order, command: PlaceOrder, *, client_ip: str) -> Charge:
        self.attempts.append(order.id)
        if self.before_charge is not None:
            await self.before_charge(order)
        return await super().create_charge(order, command, client_ip=client_ip)

    @override
    async def find_charge(self, order: Order) -> Charge | None:
        if self.before_find is not None:
            await self.before_find(order)
        return await super().find_charge(order)


@dataclass
class RawResponse:
    status: int
    body: bytes


async def raw_request(
    app: ASGIApp, path: str, *, headers: list[tuple[bytes, bytes]], chunks: list[bytes], method: str = "POST"
) -> RawResponse:
    """Fala ASGI direto, para enviar cabeçalhos e pedaços que um cliente HTTP comum não enviaria."""
    pending = [{"type": "http.request", "body": chunk, "more_body": True} for chunk in chunks]
    pending.append({"type": "http.request", "body": b"", "more_body": False})
    received: list[Message] = []

    async def receive() -> Message:
        return pending.pop(0) if pending else {"type": "http.disconnect"}

    async def send(message: Message) -> None:
        received.append(message)

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": headers,
        "client": ("203.0.113.7", 50000),
        "server": ("testserver", 80),
    }
    await app(scope, receive, send)
    status = TypeAdapter(int).validate_python(received[0]["status"])
    return RawResponse(status, b"".join(TypeAdapter(bytes).validate_python(m.get("body", b"")) for m in received[1:]))


async def submit(client: httpx.AsyncClient, *, key: str | None = None, **changes: object) -> httpx.Response:
    headers = {"Idempotency-Key": key or str(uuid4())}
    return await client.post("/api/orders", json=pix_payload(**changes), headers=headers)
