"""Anonimização em corrida com pagamentos, e-mails e leituras, e o que sobra nos bytes do banco."""

import asyncio
import logging
import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Final, override

import pytest
import time_machine

from app.domain.errors import EmailDeliveryError
from app.domain.models import EmailKind, EmailMessage, OrderStatus, OutboxEmail, PaymentEventKind
from app.infra.db.database import Database
from app.infra.db.mural import SqliteMuralRepository
from app.infra.db.outbox import SqliteEmailOutbox
from tests.adversarial.support import MailRecorder, ScriptedGateway, as_object, mail_worker, place
from tests.conftest import ADMIN_ASSERTION, World, build_world
from tests.factories import PayerFactory, PaymentEventFactory, PlaceOrderFactory

if TYPE_CHECKING:
    from pathlib import Path

    import httpx

    from app.domain.models import Catalog, Order, OrderId, PaymentCapabilities

pytestmark = pytest.mark.anyio

ADMIN: Final = {"Cf-Access-Jwt-Assertion": ADMIN_ASSERTION}
BURST: Final = 16

NAME: Final = "Zenobia Quintaneiro"
EMAIL: Final = "canario@pagador-secreto.example"
NICKNAME: Final = "Apelido Canario"
MESSAGE: Final = "Recado que so este convidado escreveu"
PERSONAL: Final = (NAME, EMAIL, NICKNAME, MESSAGE)


async def _place(world: World) -> Order:
    payer = PayerFactory.build(full_name=NAME, email=EMAIL)
    return await place(world, PlaceOrderFactory.build(payer=payer, nickname=NICKNAME, message=MESSAGE))


async def _deliver(world: World, order: Order, kind: PaymentEventKind) -> OrderStatus | None:
    return await world.payment_events.handle(PaymentEventFactory.build(order_id=order.id, kind=kind))


async def _paid(world: World) -> Order:
    order = await _place(world)
    assert await _deliver(world, order, PaymentEventKind.PAID) is OrderStatus.PAID
    return order


async def _erase(client: httpx.AsyncClient, order_id: OrderId) -> dict[str, object]:
    answer = await client.delete(f"/api/admin/orders/{order_id}/personal-data", headers=ADMIN)
    assert answer.status_code == 200, answer.text
    return as_object(answer)


def _leftovers(folder: Path) -> list[tuple[str, str]]:
    """Que dado pessoal ainda está nos bytes de cada arquivo do banco, mesmo onde nenhuma consulta chega."""
    return [
        (path.name, needle)
        for path in sorted(folder.glob("pokemart.db*"))
        for needle in PERSONAL
        if needle.encode() in path.read_bytes()
    ]


class _PausedAfterReading(SqliteEmailOutbox):
    """Segura o worker logo depois de ler a fila, antes de ele pegar a trava do pedido."""

    def __init__(self, database: Database) -> None:
        super().__init__(database)
        self.has_read: asyncio.Event = asyncio.Event()
        self.proceed: asyncio.Event = asyncio.Event()

    @override
    async def due_emails(self, *, now: datetime, limit: int) -> tuple[OutboxEmail, ...]:
        emails = await super().due_emails(now=now, limit=limit)
        self.has_read.set()
        _ = await self.proceed.wait()
        return emails


async def test_an_email_read_from_the_queue_before_the_erasure_never_leaves(world: World) -> None:
    order = await _paid(world)
    mail, outbox = MailRecorder(), _PausedAfterReading(world.database)
    sending = asyncio.create_task(mail_worker(world, mail, outbox=outbox).process_due())
    _ = await outbox.has_read.wait()
    _ = await world.admin.anonymize(order.id)
    outbox.proceed.set()
    assert await sending == len(EmailKind)
    assert mail.sent == []


@pytest.mark.parametrize("failure", [None, EmailDeliveryError("http_503", retryable=True)])
async def test_the_erasure_waits_for_the_email_that_is_already_leaving(
    world: World, failure: EmailDeliveryError | None
) -> None:
    """O envio em andamento termina antes. Depois da resposta nada mais sai, nem a repetição de uma falha."""
    order = await _paid(world)
    leaving, proceed = asyncio.Event(), asyncio.Event()

    async def linger(_message: EmailMessage) -> None:
        leaving.set()
        _ = await proceed.wait()
        if failure is not None:
            raise failure

    mail = MailRecorder(on_send=linger)
    worker = mail_worker(world, mail)
    sending = asyncio.create_task(worker.process_due())
    _ = await leaving.wait()
    erasing = asyncio.create_task(world.admin.anonymize(order.id))
    await asyncio.sleep(0.2)
    assert not erasing.done()
    proceed.set()
    assert (await erasing).anonymized_at is not None
    _ = await sending
    already_out = 0 if failure else 1
    assert len(mail.sent) == already_out
    with time_machine.travel(datetime.now(UTC) + timedelta(days=1), tick=False):
        assert await worker.process_due() == 0
    assert len(mail.sent) == already_out


@pytest.mark.parametrize("kind", [PaymentEventKind.PAID, PaymentEventKind.REFUNDED])
async def test_a_payment_event_racing_the_erasure_brings_nothing_back(world: World, kind: PaymentEventKind) -> None:
    for index in range(BURST):
        order = await _place(world)
        assert await _deliver(world, order, PaymentEventKind.EXPIRED) is OrderStatus.EXPIRED
        if index % 2:
            _ = await asyncio.gather(world.admin.anonymize(order.id), _deliver(world, order, kind))
        else:
            _ = await asyncio.gather(_deliver(world, order, kind), world.admin.anonymize(order.id))
        stored = await world.orders.get(order.id)
        assert stored is not None
        assert stored.status.value == kind.value
        assert stored.anonymized_at is not None
        assert (stored.payer_name, stored.payer_email, stored.nickname, stored.message) == (None,) * 4
        assert await world.orders.token_hashes(order.id) == ()
    assert await SqliteMuralRepository(world.database).admin_entries(before=None, limit=50) == ()
    mail = MailRecorder()
    _ = await mail_worker(world, mail).process_due()
    for message in mail.sent:
        assert message.kind is EmailKind.COUPLE_ALERT
        assert not [needle for needle in PERSONAL if needle in f"{message.subject}\n{message.text}\n{message.html}"]


async def test_a_burst_of_erasures_is_a_single_one(
    client: httpx.AsyncClient, world: World, caplog: pytest.LogCaptureFixture
) -> None:
    order = await _paid(world)
    with caplog.at_level(logging.INFO):
        answers = await asyncio.gather(*(_erase(client, order.id) for _ in range(BURST)))
    assert len({str(answer["anonymized_at"]) for answer in answers}) == 1
    assert [record.message for record in caplog.records].count("order_anonymized") == 1


async def test_the_site_keeps_working_during_the_erasure(
    client: httpx.AsyncClient, world: World, tmp_path: Path
) -> None:
    """A limpeza do arquivo espera as leituras do próprio site em vez de falhar por causa delas."""
    orders = [await _paid(world) for _ in range(4)]

    async def visit() -> None:
        for _ in range(30):
            assert (await client.get("/api/mural")).status_code == 200

    async def buy() -> None:
        for _ in range(4):
            bought = await place(world)
            assert await _deliver(world, bought, PaymentEventKind.PAID) is OrderStatus.PAID

    _ = await asyncio.gather(visit(), buy(), visit(), *(_erase(client, order.id) for order in orders))
    assert _leftovers(tmp_path) == []
    assert (await client.get("/api/mural")).text.count("Tia do Pavê") == 4


async def test_a_gateway_answer_after_the_erasure_restores_nothing(
    database: Database, catalog: Catalog, capabilities: PaymentCapabilities
) -> None:
    """O webhook pode chegar, e o pedido ser anonimizado, antes de o gateway responder à própria cobrança."""
    gateway = ScriptedGateway(capabilities)
    world = build_world(database, catalog, gateway)

    async def pay_and_erase(order: Order) -> None:
        assert await _deliver(world, order, PaymentEventKind.PAID) is OrderStatus.PAID
        _ = await world.admin.anonymize(order.id)

    gateway.before_charge = pay_and_erase
    order = await _place(world)
    assert order.status is OrderStatus.PAID
    assert order.gateway_payment_id == gateway.charges[order.id].payment_id
    assert gateway.charges[order.id].pix is not None
    assert (order.pix, order.payer_name, order.message) == (None, None, None)
    assert await world.orders.token_hashes(order.id) == ()


async def test_copies_left_behind_by_the_past_also_disappear(
    tmp_path: Path, catalog: Catalog, capabilities: PaymentCapabilities
) -> None:
    """Uma tabela refeita com o `secure_delete` desligado deixa a cópia antiga em páginas que ninguém mais lê."""
    path = tmp_path / "pokemart.db"
    database = Database(path)
    await database.open()
    order = await _paid(build_world(database, catalog, ScriptedGateway(capabilities)))
    await database.close()
    with closing(sqlite3.connect(path, isolation_level=None)) as connection:
        for statement in (
            "PRAGMA secure_delete = OFF",
            "CREATE TABLE old_orders AS SELECT * FROM orders",
            "DROP TABLE old_orders",
        ):
            _ = connection.execute(statement)
    assert path.read_bytes().count(EMAIL.encode()) == 2

    await database.open()
    try:
        world = build_world(database, catalog, ScriptedGateway(capabilities))
        erased = await world.admin.anonymize(order.id)
        assert erased.payer_email is None
        assert _leftovers(tmp_path) == []
    finally:
        await database.close()
    assert _leftovers(tmp_path) == []
