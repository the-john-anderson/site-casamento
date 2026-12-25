"""Anonimização de um pedido pelo admin (LGPD, art. 18): contrato, repetição e o que acontece com ele depois."""

import logging
import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Final
from uuid import uuid4

import aiosqlite
import pytest

from app.domain.errors import StorageError
from app.domain.models import PRIVACY_VERSION, Charge, EmailKind, Order, OrderStatus, PaymentEventKind, PixCode
from app.infra.db.database import Database
from tests.adversarial.support import (
    MailRecorder,
    as_object,
    assert_problem,
    mail_worker,
    order_id_of,
    order_token_of,
    place,
)
from tests.conftest import ADMIN_ASSERTION, World, post_order
from tests.factories import PaymentEventFactory, PlaceOrderFactory

if TYPE_CHECKING:
    from collections.abc import Iterable
    from pathlib import Path

    import httpx

    from app.domain.models import OrderId

pytestmark = pytest.mark.anyio

ADMIN: Final = {"Cf-Access-Jwt-Assertion": ADMIN_ASSERTION}
PERSONAL: Final = ("Maria", "maria@example.com", "Tia do Pavê", "Felicidades!")


async def _erase(client: httpx.AsyncClient, order_id: object) -> httpx.Response:
    return await client.delete(f"/api/admin/orders/{order_id}/personal-data", headers=ADMIN)


async def _deliver(world: World, order_id: OrderId, kind: PaymentEventKind) -> OrderStatus | None:
    return await world.payment_events.handle(PaymentEventFactory.build(order_id=order_id, kind=kind))


async def _stored(world: World, order_id: OrderId) -> Order:
    order = await world.orders.get(order_id)
    assert order is not None
    return order


async def _queued(world: World) -> list[tuple[OrderId, EmailKind]]:
    due = await world.outbox.due_emails(now=datetime.now(UTC) + timedelta(days=1), limit=50)
    return sorted((email.order_id, email.kind) for email in due)


async def test_the_answer_shows_what_is_left(client: httpx.AsyncClient, world: World) -> None:
    order_id = order_id_of(await post_order(client, str(uuid4())))
    assert await _deliver(world, order_id, PaymentEventKind.PAID) is OrderStatus.PAID
    erased = await _erase(client, order_id)
    assert erased.status_code == 200, erased.text
    body = as_object(erased)
    assert (body["id"], body["status"], body["total"]) == (str(order_id), "paid", "321.00")
    assert (body["immortal_tier"], body["method"], body["installments"]) == ("common", "pix", 1)
    assert [body[field] for field in ("payer_name", "payer_email", "nickname", "message")] == [None] * 4
    assert body["privacy_version"] == PRIVACY_VERSION
    for field in ("created_at", "paid_at", "privacy_accepted_at", "anonymized_at"):
        assert body[field] is not None, field
    assert '"name":"Sofá da Soneca Lendária","amount":"320.00","percent":"10.00"' in erased.text
    listed = await client.get("/api/admin/orders", headers=ADMIN)
    assert as_object(listed)["orders"] == [body]


async def test_nothing_personal_is_left_to_read(client: httpx.AsyncClient, world: World) -> None:
    key = str(uuid4())
    created = await post_order(client, key)
    order_id = order_id_of(created)
    original = await _stored(world, order_id)
    assert original.gateway_payment_id is not None
    assert original.pix is not None
    assert await _deliver(world, order_id, PaymentEventKind.PAID) is OrderStatus.PAID
    assert "Tia do Pavê" in (await client.get("/api/mural")).text
    assert (await _erase(client, order_id)).status_code == 200

    assert "Tia do Pavê" not in (await client.get("/api/mural")).text
    assert as_object(await client.get("/api/admin/mural", headers=ADMIN))["entries"] == []
    cookie = {"Cookie": f"order_token={order_token_of(created)}"}
    for path in (f"/api/orders/{order_id}", f"/api/orders/{order_id}/events"):
        _ = assert_problem(await client.get(path, headers=cookie), 404, "not-found")
    assert await _queued(world) == []
    stored = await _stored(world, order_id)
    # O identificador do gateway fica: é por ele que o casal concilia o pagamento.
    assert (stored.gateway_payment_id, stored.pix) == (original.gateway_payment_id, None)

    # A chave antiga não recria nem a cobrança nem a credencial.
    _ = assert_problem(await post_order(client, key), 409, "idempotency-conflict")
    assert await world.orders.token_hashes(order_id) == ()
    assert len(world.gateway.charges) == 1


async def test_repeating_changes_nothing_and_logs_once(
    client: httpx.AsyncClient, world: World, caplog: pytest.LogCaptureFixture
) -> None:
    order_id = order_id_of(await post_order(client, str(uuid4())))
    _ = await _deliver(world, order_id, PaymentEventKind.PAID)
    with caplog.at_level(logging.INFO):
        first, second = await _erase(client, order_id), await _erase(client, order_id)
    assert (first.status_code, second.status_code) == (200, 200)
    assert first.json() == second.json()
    (record,) = [record for record in caplog.records if record.message == "order_anonymized"]
    logged = str(vars(record))
    assert str(order_id) in logged
    assert not [text for text in PERSONAL if text in logged]


async def test_missing_and_pending_orders_are_refused(client: httpx.AsyncClient, world: World) -> None:
    _ = assert_problem(await _erase(client, uuid4()), 404, "not-found")
    _ = assert_problem(await _erase(client, "nao-e-uuid"), 422, "validation")
    created = await post_order(client, str(uuid4()))
    order_id = order_id_of(created)
    before = await _stored(world, order_id)
    _ = assert_problem(await _erase(client, order_id), 409, "order-pending")
    assert await _stored(world, order_id) == before
    assert (await client.get(f"/api/orders/{order_id}")).json() == created.json()


@pytest.mark.parametrize(
    ("kinds", "status"),
    [
        ((PaymentEventKind.PAID,), OrderStatus.PAID),
        ((PaymentEventKind.EXPIRED,), OrderStatus.EXPIRED),
        ((PaymentEventKind.DECLINED,), OrderStatus.DECLINED),
        ((PaymentEventKind.PAID, PaymentEventKind.REFUNDED), OrderStatus.REFUNDED),
    ],
)
async def test_only_that_order_loses_its_data(
    client: httpx.AsyncClient, world: World, kinds: tuple[PaymentEventKind, ...], status: OrderStatus
) -> None:
    target, neighbor = await place(world), await place(world, PlaceOrderFactory.build(nickname="Vizinho"))
    for order in (target, neighbor):
        for kind in kinds:
            _ = await _deliver(world, order.id, kind)
    untouched, summary = await _stored(world, neighbor.id), await client.get("/api/admin/summary", headers=ADMIN)
    emails = [entry for entry in await _queued(world) if entry[0] == neighbor.id]

    assert as_object(await _erase(client, target.id))["status"] == status.value
    assert (await _stored(world, target.id)).payer_name is None
    assert await _stored(world, neighbor.id) == untouched
    assert untouched.payer_name == "Maria da Silva"
    assert len(await world.orders.token_hashes(neighbor.id)) == 1
    assert await _queued(world) == emails
    assert ("Vizinho" in (await client.get("/api/mural")).text) is (status is OrderStatus.PAID)
    # Os valores ficam: o painel soma o mesmo de antes.
    assert (await client.get("/api/admin/summary", headers=ADMIN)).json() == summary.json()


async def test_an_erased_order_that_is_paid_later_stays_private(client: httpx.AsyncClient, world: World) -> None:
    order_id = order_id_of(await post_order(client, str(uuid4())))
    assert await _deliver(world, order_id, PaymentEventKind.EXPIRED) is OrderStatus.EXPIRED
    assert (await _erase(client, order_id)).status_code == 200
    # Sem recado e sem recibo; só o aviso ao casal sai.
    assert await _deliver(world, order_id, PaymentEventKind.PAID) is OrderStatus.PAID
    assert (await client.get("/api/mural")).json() == {"hall_of_fame": [], "entries": [], "next_before": None}
    assert await _queued(world) == [(order_id, EmailKind.COUPLE_ALERT)]
    # Repetir a anonimização não apaga da fila o aviso que veio depois dela.
    assert (await _erase(client, order_id)).status_code == 200
    mail = MailRecorder()
    assert await mail_worker(world, mail).process_due() == 1
    (alert,) = mail.sent
    assert alert.subject == "Novo presente: R$ 321,00"
    assert "já tinham sido apagados" in alert.text
    assert not [text for text in PERSONAL if text in alert.text + alert.html]


async def test_a_refund_after_the_erasure_works_as_usual(client: httpx.AsyncClient, world: World) -> None:
    paid, late = await place(world), await place(world)
    assert await _deliver(world, paid.id, PaymentEventKind.PAID) is OrderStatus.PAID
    assert await _deliver(world, late.id, PaymentEventKind.EXPIRED) is OrderStatus.EXPIRED
    for order in (paid, late):
        assert (await _erase(client, order.id)).status_code == 200
    assert await _deliver(world, late.id, PaymentEventKind.PAID) is OrderStatus.PAID
    for order in (paid, late):
        assert await _deliver(world, order.id, PaymentEventKind.REFUNDED) is OrderStatus.REFUNDED
        stored = await _stored(world, order.id)
        assert stored.status is OrderStatus.REFUNDED
        assert (stored.payer_name, stored.payer_email, stored.nickname, stored.message) == (None,) * 4
    summary = as_object(await client.get("/api/admin/summary", headers=ADMIN))
    assert (summary["paid_total"], summary["refunded_orders"]) == ("0.00", 2)


async def test_the_gateway_answer_never_restores_the_data(client: httpx.AsyncClient, world: World) -> None:
    order_id = order_id_of(await post_order(client, str(uuid4())))
    _ = await _deliver(world, order_id, PaymentEventKind.PAID)
    assert (await _erase(client, order_id)).status_code == 200
    pix = PixCode(qr_code_base64="iVBORw0KGgo=", copy_paste="00020126", expires_at=datetime.now(UTC))
    await world.orders.save_charge(order_id, Charge(payment_id="pay_conciliacao", pix=pix))
    await world.orders.add_token(order_id, "hash-tardio")
    stored = await _stored(world, order_id)
    assert (stored.gateway_payment_id, stored.pix) == ("pay_conciliacao", None)
    assert await world.orders.token_hashes(order_id) == ()


async def test_a_failed_cleanup_is_completed_by_repeating(
    client: httpx.AsyncClient, world: World, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """Os dados já saíram das tabelas, e a auditoria já foi registrada; falta só reescrever o arquivo."""
    order_id = order_id_of(await post_order(client, str(uuid4())))
    _ = await _deliver(world, order_id, PaymentEventKind.PAID)
    cleaned: list[Database] = []

    async def busy(_self: Database) -> None:
        raise StorageError

    async def count(self: Database) -> None:
        cleaned.append(self)

    with caplog.at_level(logging.INFO):
        with monkeypatch.context() as patch:
            patch.setattr(Database, "scrub", busy)
            _ = assert_problem(await _erase(client, order_id), 500, "internal")
        assert (await _stored(world, order_id)).payer_name is None
        monkeypatch.setattr(Database, "scrub", count)
        assert (await _erase(client, order_id)).status_code == 200
    assert cleaned == [world.database]
    assert [record.message for record in caplog.records].count("order_anonymized") == 1


async def test_the_cleanup_reports_a_file_in_use(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.infra.db.database._BUSY_TIMEOUT_MS", 50)
    path = tmp_path / "busy.db"
    database = Database(path)
    await database.open()
    try:
        async with database.transaction() as writer:
            _ = await writer.execute("INSERT INTO webhook_events (event_id, type, received_at) VALUES ('e1', 't', 'd')")
        with closing(sqlite3.connect(path, isolation_level=None)) as blocker:
            # Outro processo gravando impede a reescrita.
            _ = blocker.execute("BEGIN IMMEDIATE")
            with pytest.raises(StorageError, match="SQLITE_BUSY"):
                await database.scrub()
            _ = blocker.execute("ROLLBACK")
            # Com uma leitura aberta, a reescrita anda, mas o corte do WAL não.
            _ = blocker.execute("BEGIN")
            _ = blocker.execute("SELECT count(*) FROM webhook_events").fetchall()
            with pytest.raises(StorageError, match="WAL"):
                await database.scrub()
            _ = blocker.execute("ROLLBACK")
        await database.scrub()
        assert (tmp_path / "busy.db-wal").read_bytes() == b""
    finally:
        await database.close()


async def test_the_wal_is_truncated_before_vacuum_even_if_vacuum_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Se o VACUUM falhar por falta de memória, os dados já apagados não podem continuar no -wal."""
    path = tmp_path / "oom.db"
    wal = tmp_path / "oom.db-wal"
    canary = "CANARIO_WAL_ANTES_DO_VACUUM"
    database = Database(path)
    await database.open()
    try:
        async with database.transaction() as writer:
            _ = await writer.execute(
                "INSERT INTO webhook_events (event_id, type, received_at) VALUES (:id, 't', 'd')",
                {"id": canary},
            )
        async with database.transaction() as writer:
            _ = await writer.execute("DELETE FROM webhook_events WHERE event_id = :id", {"id": canary})
        assert canary.encode() in wal.read_bytes()

        real_execute = aiosqlite.Connection.execute

        async def _oom() -> None:
            message = "out of memory"
            raise sqlite3.OperationalError(message)

        def fail_vacuum(
            connection: aiosqlite.Connection, sql: str, parameters: Iterable[object] | None = None
        ) -> object:
            if sql == "VACUUM":
                return _oom()
            return real_execute(connection, sql, parameters)

        monkeypatch.setattr(aiosqlite.Connection, "execute", fail_vacuum)
        with pytest.raises(StorageError):
            await database.scrub()
        assert wal.read_bytes() == b""
    finally:
        await database.close()
