from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import uuid4

import anyio
import pytest
import time_machine

from app.application.order_sweeper import UNCONFIRMED_TTL, UNPAID_TTL, OrderSweeper
from app.domain.errors import PaymentAmbiguousError, PaymentUnavailableError
from app.domain.models import Charge, ChargeState, Order, OrderStatus, PlaceOrder
from app.infra.db.rows import fetch_all
from app.infra.payments.mock import MockPaymentGateway
from tests.factories import PaymentEventFactory, PlaceOrderFactory

if TYPE_CHECKING:
    from tests.conftest import World

pytestmark = pytest.mark.anyio

LATE = UNCONFIRMED_TTL + timedelta(minutes=1)


async def _unconfirmed(world: World, state: ChargeState, *, known_to_gateway: bool = False) -> Order:
    placed = await world.checkout.place_order(PlaceOrderFactory.build(), idempotency_key=uuid4(), client_ip="::1")
    await world.orders.set_charge_state(placed.order.id, state)
    if not known_to_gateway:
        world.gateway.charges.clear()
    return placed.order


def _sweeper(world: World) -> OrderSweeper:
    return OrderSweeper(checkout=world.checkout, notifier=world.signals)


async def _sweep_later(world: World) -> int:
    with time_machine.travel(datetime.now(UTC) + LATE, tick=False):
        return await _sweeper(world).sweep()


@pytest.mark.parametrize("state", [ChargeState.AMBIGUOUS, ChargeState.IN_FLIGHT, ChargeState.NOT_CHARGED])
async def test_orders_unknown_to_the_gateway_expire(world: World, state: ChargeState) -> None:
    order = await _unconfirmed(world, state)
    assert await _sweeper(world).sweep() == 0
    assert await _sweep_later(world) == 1
    assert await world.orders.get_status(order.id) is OrderStatus.EXPIRED
    assert world.signals.notified == [order.id]
    assert await _sweep_later(world) == 0


async def test_orders_that_ended_unpaid_are_deleted_after_a_month(world: World) -> None:
    """Sem isto, quem criasse pedidos sem pagar encheria o disco que o banco divide com 30 cópias de backup."""
    expired = await _unconfirmed(world, ChargeState.AMBIGUOUS)
    paid = await _unconfirmed(world, ChargeState.CREATED, known_to_gateway=True)
    waiting = await _unconfirmed(world, ChargeState.CREATED, known_to_gateway=True)
    _ = await world.payment_events.handle(PaymentEventFactory.build(order_id=paid.id, value=paid.total))
    assert await _sweep_later(world) == 1

    for age, kept in ((UNPAID_TTL - timedelta(hours=1), True), (UNPAID_TTL + timedelta(hours=1), False)):
        with time_machine.travel(datetime.now(UTC) + age, tick=False):
            _ = await _sweeper(world).sweep()
        assert (await world.orders.get(expired.id) is not None) is kept
    # Pago nunca sai por aqui, e pendente com cobrança registrada ainda pode ser pago.
    assert await world.orders.get_status(paid.id) is OrderStatus.PAID
    assert await world.orders.get_status(waiting.id) is OrderStatus.PENDING
    async with world.database.read() as connection:
        orphans = "SELECT order_id FROM order_lines WHERE order_id = :id UNION ALL SELECT order_id FROM order_tokens "
        assert not await fetch_all(connection, orphans + "WHERE order_id = :id", {"id": str(expired.id)})


async def test_the_pix_code_leaves_with_the_wait(world: World) -> None:
    placed = await world.checkout.place_order(PlaceOrderFactory.build(), idempotency_key=uuid4(), client_ip="::1")
    order_id = placed.order.id
    assert placed.order.pix is not None
    _ = await world.payment_events.handle(PaymentEventFactory.build(order_id=order_id, value=placed.order.total))
    # A resposta do gateway que chega depois do webhook não traz o código de volta.
    charge = Charge(payment_id="pay_tarde", installment_id=None, pix=placed.order.pix)
    await world.orders.save_charge(order_id, charge)
    stored = await world.orders.get(order_id)
    assert stored is not None
    assert (stored.status, stored.pix, stored.lacks_pix_code) == (OrderStatus.PAID, None, False)


async def test_a_late_webhook_still_wins(world: World) -> None:
    order = await _unconfirmed(world, ChargeState.AMBIGUOUS)
    assert await _sweep_later(world) == 1
    assert await world.payment_events.handle(PaymentEventFactory.build(order_id=order.id)) is OrderStatus.PAID


async def test_reconciliation_comes_first(world: World) -> None:
    order = await _unconfirmed(world, ChargeState.AMBIGUOUS, known_to_gateway=True)
    assert await _sweep_later(world) == 0
    stored = await world.orders.get(order.id)
    assert stored is not None
    assert stored.status is OrderStatus.PENDING
    assert stored.charge_state is ChargeState.CREATED


async def test_registered_orders_are_left_to_the_gateway(world: World) -> None:
    order = await _unconfirmed(world, ChargeState.CREATED)
    assert await _sweep_later(world) == 0
    assert await world.orders.get_status(order.id) is OrderStatus.PENDING


async def test_the_deadline_counts_from_the_last_charge_attempt(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    """Uma nova tentativa aos 58 minutos ainda pode ser cobrada: expirar logo depois convidaria a pagar duas vezes."""
    failures = [PaymentUnavailableError(), PaymentAmbiguousError()]

    async def fail(self: MockPaymentGateway, order: Order, command: PlaceOrder, *, client_ip: str) -> Charge:
        del self, order, command, client_ip
        raise failures.pop(0)

    monkeypatch.setattr(MockPaymentGateway, "create_charge", fail)
    command, key = PlaceOrderFactory.build(), uuid4()
    start = datetime.now(UTC)
    retried = start + timedelta(minutes=58)
    with pytest.raises(PaymentUnavailableError):
        _ = await world.checkout.place_order(command, idempotency_key=key, client_ip="::1")
    with time_machine.travel(retried, tick=False):
        order = (await world.checkout.place_order(command, idempotency_key=key, client_ip="::1")).order
    assert order.charge_state is ChargeState.AMBIGUOUS
    with time_machine.travel(start + LATE, tick=False):
        assert await _sweeper(world).sweep() == 0
    # A lista de candidatos é lida antes da trava do pedido, então a gravação confere o prazo de novo.
    assert not await world.orders.expire_unconfirmed(order.id, attempted_before=retried)
    assert await world.orders.get_status(order.id) is OrderStatus.PENDING
    with time_machine.travel(retried + LATE, tick=False):
        assert await _sweeper(world).sweep() == 1


async def test_an_offline_gateway_postpones_the_decision(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    order = await _unconfirmed(world, ChargeState.AMBIGUOUS)

    async def offline(self: MockPaymentGateway, order: Order) -> Charge | None:
        del self, order
        raise PaymentUnavailableError

    with monkeypatch.context() as patch:
        patch.setattr(MockPaymentGateway, "find_charge", offline)
        assert await _sweep_later(world) == 0
    assert await world.orders.get_status(order.id) is OrderStatus.PENDING
    assert await _sweep_later(world) == 1


async def test_payment_during_the_sweep_is_not_overwritten(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    order = await _unconfirmed(world, ChargeState.AMBIGUOUS)

    async def pay_meanwhile(self: MockPaymentGateway, order: Order) -> Charge | None:
        del self
        _ = await world.payment_events.handle(PaymentEventFactory.build(order_id=order.id))
        return None

    monkeypatch.setattr(MockPaymentGateway, "find_charge", pay_meanwhile)
    assert await _sweep_later(world) == 0
    assert await world.orders.get_status(order.id) is OrderStatus.PAID


async def test_running_sweeper_survives_a_storage_failure(world: World) -> None:
    await world.database.close()
    with anyio.move_on_after(0.1) as scope:
        await _sweeper(world).run()
    assert scope.cancelled_caught
