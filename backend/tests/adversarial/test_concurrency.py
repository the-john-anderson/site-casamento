"""Corridas contra um SQLite em disco, inclusive com dois processos simulados no mesmo arquivo."""

import asyncio
import threading
from typing import TYPE_CHECKING, Protocol, cast
from uuid import uuid4

import pytest

from app.domain.models import ChargeState, EmailKind, OrderStatus, PaymentEventKind
from app.infra.db.database import Database
from app.infra.db.rows import fetch_all
from tests.adversarial.support import ScriptedGateway, as_object, order_id_of, place, submit
from tests.conftest import WEBHOOK_TOKEN, World, build_world
from tests.factories import WITHOUT_MESSAGE, PaymentEventFactory, PlaceOrderFactory, card_payment

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator, Callable
    from pathlib import Path

    import httpx

    from app.domain.models import Catalog, Order, PaymentCapabilities

pytestmark = pytest.mark.anyio

BURST = 32


class _WithFunctions(Protocol):
    """O aiosqlite publica este método com o tipo da função incompleto."""

    async def create_function(self, name: str, num_params: int, func: Callable[[], int]) -> None: ...


@pytest.fixture
async def twins(
    tmp_path: Path, catalog: Catalog, capabilities: PaymentCapabilities
) -> AsyncGenerator[tuple[World, World]]:
    """Dois backends com conexões próprias no mesmo arquivo e o mesmo gateway."""
    gateway = ScriptedGateway(capabilities)
    databases = [Database(tmp_path / "compartilhado.db") for _ in range(2)]
    for database in databases:
        await database.open()
    first, second = (build_world(database, catalog, gateway) for database in databases)
    yield first, second
    for database in databases:
        await database.close()


async def _count(world: World, table: str) -> int:
    queries = {
        "orders": "SELECT count(*) AS n FROM orders",
        "email_outbox": "SELECT count(*) AS n FROM email_outbox",
        "mural_entries": "SELECT count(*) AS n FROM mural_entries",
        "webhook_events": "SELECT count(*) AS n FROM webhook_events",
        "order_lines": "SELECT count(*) AS n FROM order_lines",
    }
    async with world.database.read() as connection:
        rows = await fetch_all(connection, queries[table], {})
    return int(str(rows[0]["n"]))


async def test_a_burst_of_the_same_webhook_pays_once(client: httpx.AsyncClient, world: World) -> None:
    order = await place(world)
    body = PaymentEventFactory.build(order_id=order.id).model_dump_json()
    headers = {"asaas-access-token": WEBHOOK_TOKEN}
    responses = await asyncio.gather(
        *(client.post("/api/webhooks/asaas", content=body, headers=headers) for _ in range(BURST))
    )
    assert {response.status_code for response in responses} == {200}
    assert world.signals.notified == [order.id]
    assert await _count(world, "webhook_events") == 1
    assert await _count(world, "email_outbox") == len(EmailKind)
    assert await _count(world, "mural_entries") == 1


async def test_different_events_for_one_payment_across_processes_pay_once(twins: tuple[World, World]) -> None:
    order = await place(twins[0])
    results = await asyncio.gather(
        *(
            twins[index % 2].payment_events.handle(PaymentEventFactory.build(order_id=order.id))
            for index in range(BURST)
        )
    )
    assert [status for status in results if status is not None] == [OrderStatus.PAID]
    assert await _count(twins[1], "webhook_events") == BURST
    assert await _count(twins[1], "email_outbox") == len(EmailKind)


async def test_payment_racing_a_refund_always_ends_refunded(twins: tuple[World, World]) -> None:
    order = await place(twins[0])
    events = [
        PaymentEventFactory.build(
            order_id=order.id, kind=PaymentEventKind.REFUNDED if index % 5 == 0 else PaymentEventKind.PAID
        )
        for index in range(BURST)
    ]
    _ = await asyncio.gather(*(twins[index % 2].payment_events.handle(event) for index, event in enumerate(events)))
    assert await twins[0].orders.get_status(order.id) is OrderStatus.REFUNDED
    assert await _count(twins[0], "mural_entries") == 0


async def test_a_burst_of_the_same_order_charges_once(
    database: Database, catalog: Catalog, capabilities: PaymentCapabilities
) -> None:
    async def linger(_order: Order) -> None:
        await asyncio.sleep(0.02)

    gateway = ScriptedGateway(capabilities, before_charge=linger)
    world = build_world(database, catalog, gateway)
    key = uuid4()
    command = PlaceOrderFactory.build()
    orders = await asyncio.gather(*(place(world, command, key=key) for _ in range(BURST)))
    assert len({order.id for order in orders}) == 1
    assert all(order.pix is not None for order in orders)
    assert len(gateway.attempts) == 1
    assert await _count(world, "orders") == 1


async def test_the_same_order_across_processes_charges_once(twins: tuple[World, World]) -> None:
    gateway = twins[0].gateway
    assert isinstance(gateway, ScriptedGateway)

    async def linger(_order: Order) -> None:
        await asyncio.sleep(0.02)

    gateway.before_charge = linger
    key = uuid4()
    command = PlaceOrderFactory.build()
    orders = await asyncio.gather(*(place(twins[index % 2], command, key=key) for index in range(BURST)))
    assert len({order.id for order in orders}) == 1
    assert len(gateway.attempts) == 1
    stored = await twins[0].orders.get(orders[0].id)
    assert stored is not None
    assert stored.charge_state is ChargeState.CREATED
    assert stored.pix is not None


@pytest.mark.parametrize(
    "bodies",
    [
        ({"nickname": "Convidado 0"}, {"nickname": "Convidado 1"}),
        # Preços diferentes: a cobrança sai pelo valor de um dos dois, e só uma vez.
        ({"immortal_tier": "gold"}, WITHOUT_MESSAGE),
    ],
)
async def test_one_key_with_two_bodies_has_one_winner(
    client: httpx.AsyncClient, world: World, bodies: tuple[dict[str, object], dict[str, object]]
) -> None:
    key = str(uuid4())
    responses = await asyncio.gather(*(submit(client, key=key, **bodies[index % 2]) for index in range(BURST)))
    assert sorted({response.status_code for response in responses}) == [201, 409]
    winners = [response for response in responses if response.status_code == 201]
    assert len({order_id_of(response) for response in winners}) == 1
    assert len({str(as_object(response)["total"]) for response in winners}) == 1
    assert len(world.gateway.charges) == 1


async def test_parallel_different_orders_do_not_mix(client: httpx.AsyncClient, world: World) -> None:
    responses = await asyncio.gather(
        *(
            submit(
                client,
                nickname=f"Convidado {index}",
                lines=[{"item_id": "sofa-soneca", "amount": f"{index + 10}.00"}],
                payment=card_payment(),
            )
            for index in range(BURST)
        )
    )
    for index, response in enumerate(responses):
        assert response.status_code == 201
        assert as_object(response)["total"] == f"{index + 11}.00"
        stored = await world.orders.get(order_id_of(response))
        assert stored is not None
        assert stored.nickname == f"Convidado {index}"
    assert await _count(world, "order_lines") == BURST


async def _abandoned_write(database: Database, started: asyncio.Event) -> None:
    async with database.transaction() as connection:
        _ = await connection.execute("INSERT INTO webhook_events (event_id, type, received_at) VALUES ('a', 'b', 'c')")
        started.set()
        await asyncio.sleep(30)


async def test_a_slow_reader_never_hides_what_was_just_saved(world: World) -> None:
    """Uma consulta lenta aberta na mesma conexão prendia a leitura seguinte em uma foto antiga do banco."""
    running, may_finish = threading.Event(), threading.Event()

    def slow() -> int:
        running.set()
        return int(may_finish.wait(5))

    async with world.database.read() as connection:
        await cast("_WithFunctions", cast("object", connection)).create_function("slow", 0, slow)
        reading = asyncio.create_task(fetch_all(connection, "SELECT slow() AS n FROM schema_migrations LIMIT 1", {}))
        assert await asyncio.to_thread(running.wait, 5)
        async with world.database.transaction() as writer:
            _ = await writer.execute("INSERT INTO webhook_events (event_id, type, received_at) VALUES ('a', 'b', 'c')")
        counting = asyncio.create_task(_count(world, "webhook_events"))
        # A contagem entra na fila da conexão antes de a consulta lenta terminar.
        await asyncio.sleep(0.01)
        may_finish.set()
        assert await counting == 1
        assert [row["n"] for row in await reading] == [1]


async def test_a_cancelled_write_leaves_the_database_usable(world: World) -> None:
    started = asyncio.Event()
    task = asyncio.create_task(_abandoned_write(world.database, started))
    _ = await started.wait()
    _ = task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert await _count(world, "webhook_events") == 0
    order = await place(world)
    assert await world.orders.get_status(order.id) is OrderStatus.PENDING
