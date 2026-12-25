import asyncio
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4, uuid7

import httpx
import pytest

from app.api.schemas import AdminOrdersView
from app.application.mural import MuralService
from app.domain.models import (
    EmailKind,
    ImmortalTier,
    Order,
    OrderId,
    OrderStatus,
    PaymentEventKind,
    PlaceOrder,
)
from app.infra.db.mural import SqliteMuralRepository
from app.infra.db.rows import fetch_all
from tests.conftest import ADMIN_ASSERTION, WEBHOOK_TOKEN, World
from tests.factories import CardPaymentFactory, PaymentEventFactory, PlaceOrderFactory

pytestmark = pytest.mark.anyio

ADMIN = {"Cf-Access-Jwt-Assertion": ADMIN_ASSERTION}


async def _place(world: World, command: PlaceOrder | None = None) -> Order:
    placed = await world.checkout.place_order(
        command or PlaceOrderFactory.build(), idempotency_key=uuid4(), client_ip="203.0.113.7"
    )
    return placed.order


async def _pay(world: World, order: Order) -> OrderStatus | None:
    return await world.payment_events.handle(PaymentEventFactory.build(order_id=order.id, value=order.total))


async def _due_kinds(world: World) -> list[EmailKind]:
    due = await world.outbox.due_emails(now=datetime.now(UTC) + timedelta(minutes=1), limit=50)
    return sorted(email.kind for email in due)


async def test_payment_publishes_and_queues_emails_once(client: httpx.AsyncClient, world: World) -> None:
    order = await _place(world)
    assert "Tia do Pavê" not in (await client.get("/api/mural")).text
    event = PaymentEventFactory.build(order_id=order.id)
    results = await asyncio.gather(*(world.payment_events.handle(event) for _ in range(5)))
    assert sorted(results, key=str) == [None] * 4 + [OrderStatus.PAID]
    later = PaymentEventFactory.build(order_id=order.id, type="PAYMENT_RECEIVED")
    assert await world.payment_events.handle(later) is None
    assert await _due_kinds(world) == sorted(EmailKind)
    assert world.signals.notified == [order.id]
    assert world.signals.wakes == 1
    mural = await client.get("/api/mural")
    assert mural.text.count("Tia do Pavê") == 1
    assert "320" not in mural.text
    assert str(order.id) not in mural.text


async def test_a_paid_order_without_message_is_only_missing_from_the_mural(
    client: httpx.AsyncClient, world: World
) -> None:
    command = PlaceOrderFactory.build(immortal_tier=ImmortalTier.NONE, message=None, nickname=None)
    order = await _place(world, command)
    assert await _pay(world, order) is OrderStatus.PAID
    assert (await client.get("/api/mural")).json() == {"hall_of_fame": [], "entries": [], "next_before": None}
    assert (await client.get("/api/admin/mural", headers=ADMIN)).json() == {"entries": [], "next_before": None}
    assert await _due_kinds(world) == sorted(EmailKind)
    page = AdminOrdersView.model_validate_json((await client.get("/api/admin/orders", headers=ADMIN)).content)
    (listed,) = page.orders
    assert (listed.id, listed.status, listed.total) == (order.id, OrderStatus.PAID, Decimal("320.00"))
    assert (listed.immortal_tier, listed.message, listed.nickname) == (ImmortalTier.NONE, None, None)
    assert (listed.payer_name, listed.payer_email) == ("Maria da Silva", "maria@example.com")


async def test_refund_is_final_and_leaves_the_mural(client: httpx.AsyncClient, world: World) -> None:
    order = await _place(world)
    assert await _pay(world, order) is OrderStatus.PAID
    refund = PaymentEventFactory.build(order_id=order.id, kind=PaymentEventKind.REFUNDED)
    assert await world.payment_events.handle(refund) is OrderStatus.REFUNDED
    assert await _pay(world, order) is None
    assert await world.orders.get_status(order.id) is OrderStatus.REFUNDED
    assert "Tia do Pavê" not in (await client.get("/api/mural")).text
    # A consulta pública também filtra pelo status; aqui, a linha sai do banco de verdade.
    async with world.database.read() as connection:
        assert await fetch_all(connection, "SELECT id FROM mural_entries", {}) == []


async def test_a_payment_after_the_refund_warns_the_couple(world: World, caplog: pytest.LogCaptureFixture) -> None:
    """É o que o Asaas manda quando a contestação é ganha: o pedido não volta, mas o log aponta qual conferir."""
    order = await _place(world)
    refund = PaymentEventFactory.build(order_id=order.id, kind=PaymentEventKind.REFUNDED)
    ignored = PaymentEventFactory.build(order_id=order.id, kind=PaymentEventKind.IGNORED)
    for event in (refund, ignored):
        _ = await world.payment_events.handle(event)
    assert "paid_event_after_refund" not in caplog.text
    assert await _pay(world, order) is None
    (record,) = [record for record in caplog.records if record.message == "paid_event_after_refund"]
    assert record.levelname == "WARNING"
    assert vars(record)["order_id"] == str(order.id)


async def test_wrong_value_does_not_confirm(world: World) -> None:
    order = await _place(world)
    for value in (Decimal("319.99"), Decimal("0.01"), None):
        assert await world.payment_events.handle(PaymentEventFactory.build(order_id=order.id, value=value)) is None
    assert await world.orders.get_status(order.id) is OrderStatus.PENDING


async def test_installments_are_matched_by_gateway_ids(world: World) -> None:
    order = await _place(world, PlaceOrderFactory.build(payment=CardPaymentFactory.build(installments=3)))
    event = PaymentEventFactory.build(
        order_id=None, payment_id="pay_outro", installment_id=order.gateway_installment_id, value=Decimal("107.00")
    )
    assert await world.payment_events.handle(event) is OrderStatus.PAID
    second = await _place(world)
    by_payment = PaymentEventFactory.build(order_id=None, payment_id=second.gateway_payment_id)
    assert await world.payment_events.handle(by_payment) is OrderStatus.PAID


async def test_unknown_orders_are_acknowledged(world: World) -> None:
    event = PaymentEventFactory.build(order_id=OrderId(uuid7()))
    assert await world.payment_events.handle(event) is None
    async with (
        world.database.read() as connection,
        connection.execute("SELECT count(*) AS n FROM webhook_events") as cursor,
    ):
        row = await cursor.fetchone()
        assert row is not None
        assert tuple(row) == (1,)


async def test_webhook_needs_the_token(client: httpx.AsyncClient, world: World) -> None:
    order = await _place(world)
    body = PaymentEventFactory.build(order_id=order.id).model_dump_json()
    for headers in ({}, {"asaas-access-token": "errado"}):
        assert (await client.post("/api/webhooks/asaas", content=body, headers=headers)).status_code == 401
    not_ascii = httpx.Headers([(b"asaas-access-token", b"n\xe3o")])
    assert (await client.post("/api/webhooks/asaas", content=body, headers=not_ascii)).status_code == 401
    accepted = await client.post("/api/webhooks/asaas", content=body, headers={"asaas-access-token": WEBHOOK_TOKEN})
    assert accepted.json() == {"received": True}
    assert await world.orders.get_status(order.id) is OrderStatus.PAID


async def test_mural_pages_and_hall_of_fame(client: httpx.AsyncClient, world: World) -> None:
    for index in range(3):
        _ = await _pay(world, await _place(world, PlaceOrderFactory.build(nickname=f"Comum {index}")))
    _ = await _pay(world, await _place(world, PlaceOrderFactory.build(nickname=None, message="Recado anônimo")))
    for tier in (ImmortalTier.LEGENDARY, ImmortalTier.GOLD):
        _ = await _pay(world, await _place(world, PlaceOrderFactory.build(nickname=f"Nick {tier}", immortal_tier=tier)))
    _ = await _pay(
        world,
        await _place(world, PlaceOrderFactory.build(immortal_tier=ImmortalTier.NONE, nickname=None, message=None)),
    )
    first = await client.get("/api/mural", params={"limit": 2})
    text = first.text
    assert text.index("Nick legendary") < text.index("Nick gold") < text.index("Anônimo") < text.index("Comum 2")
    assert "Recado anônimo" in text
    assert "Maria da Silva" not in text
    assert "Comum 1" not in text
    cursor = text.rpartition('"next_before":"')[2].partition('"')[0]
    second = await client.get("/api/mural", params={"limit": 2, "before": cursor})
    assert "Comum 1" in second.text
    assert "Comum 0" in second.text
    assert '"hall_of_fame":[]' in second.text
    assert '"next_before":null' in second.text
    assert (await client.get("/api/mural", params={"limit": 51})).status_code == 422


async def test_every_paid_immortal_message_stays_in_the_hall(world: World) -> None:
    for tier in (ImmortalTier.LEGENDARY, *[ImmortalTier.GOLD] * 51):
        _ = await _pay(world, await _place(world, PlaceOrderFactory.build(immortal_tier=tier)))
    page = await MuralService(SqliteMuralRepository(world.database)).public_page(before=None, limit=20)
    assert [entry.tier for entry in page.hall_of_fame] == [ImmortalTier.LEGENDARY] + [ImmortalTier.GOLD] * 51
    assert len({entry.id for entry in page.hall_of_fame}) == 52


async def test_admin_needs_identity(client: httpx.AsyncClient) -> None:
    for path in ("summary", "orders", "mural"):
        assert (await client.get(f"/api/admin/{path}")).status_code == 401
    assert (await client.patch(f"/api/admin/mural/{uuid4()}", json={"hidden": True})).status_code == 401
    assert (await client.delete(f"/api/admin/orders/{uuid4()}/personal-data")).status_code == 401


async def test_admin_totals_and_orders(client: httpx.AsyncClient, world: World) -> None:
    paid = await _place(world, PlaceOrderFactory.build(immortal_tier=ImmortalTier.GOLD))
    _ = await _pay(world, paid)
    _ = await _place(world, PlaceOrderFactory.build(nickname="Ainda não pagou"))
    summary = await client.get("/api/admin/summary", headers=ADMIN)
    assert summary.json() == {
        "paid_total": "370.00",
        "gifts_total": "320.00",
        "immortal_total": "50.00",
        "paid_orders": 1,
        "pending_orders": 1,
        "refunded_orders": 0,
        "items": [{"item_id": "sofa-soneca", "name": "Sofá da Soneca Lendária", "total": "320.00", "contributions": 1}],
    }
    orders = await client.get("/api/admin/orders", headers=ADMIN, params={"limit": 1})
    assert "Ainda não pagou" in orders.text
    assert '"percent":"10.00"' in orders.text
    assert '"privacy_version":"2026-12-24"' in orders.text
    assert '"privacy_accepted_at":null' not in orders.text
    assert '"anonymized_at":null' in orders.text
    assert '"next_before":null' not in orders.text


async def test_admin_hides_and_restores(client: httpx.AsyncClient, world: World) -> None:
    _ = await _pay(world, await _place(world))
    listed = await client.get("/api/admin/mural", headers=ADMIN)
    entry_id = listed.text.partition('"id":"')[2].partition('"')[0]
    for hidden in (True, False):
        updated = await client.patch(f"/api/admin/mural/{entry_id}", json={"hidden": hidden}, headers=ADMIN)
        assert f'"hidden":{str(hidden).lower()}' in updated.text
        assert ("Tia do Pavê" in (await client.get("/api/mural")).text) is not hidden
    missing = await client.patch(f"/api/admin/mural/{uuid4()}", json={"hidden": True}, headers=ADMIN)
    assert missing.status_code == 404
