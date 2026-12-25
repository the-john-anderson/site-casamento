"""Webhook de pagamento: um evento, uma transação, efeito único por pedido."""

import logging
from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import UUID, uuid7

from app.domain.errors import NotFoundError
from app.domain.lifecycle import next_status
from app.domain.models import (
    EmailKind,
    MuralEntryId,
    Order,
    OrderId,
    OrderStatus,
    OutboxId,
    PaymentEvent,
    PaymentEventKind,
)
from app.domain.money import CENT
from app.domain.pricing import matches_expected_value

if TYPE_CHECKING:
    from app.domain.ports import OrderNotifier, OrderRepository, PaymentEventTransaction, Wakeable

logger = logging.getLogger(__name__)


class PaymentEventService:
    def __init__(self, *, orders: OrderRepository, notifier: OrderNotifier, email_worker: Wakeable) -> None:
        self._orders: OrderRepository = orders
        self._notifier: OrderNotifier = notifier
        self._email_worker: Wakeable = email_worker

    async def handle(self, event: PaymentEvent) -> OrderStatus | None:
        """Aplica o evento e devolve o novo status, ou `None` se nada mudou."""
        now = datetime.now(UTC)
        async with self._orders.payment_event_transaction() as tx:
            if not await tx.record_event(event, received_at=now):
                return None
            order = await tx.find_order(event)
            if order is None:
                return None
            status = _decide(order, event)
            if status is None:
                return None
            await _apply(tx, order, status, now=now)
        self._notifier.notify(order.id)
        if status is OrderStatus.PAID:
            self._email_worker.wake()
        return status

    async def simulate_confirmation(self, order_id: UUID) -> None:
        """Só para o gateway mock: confirma pelo mesmo caminho do webhook real."""
        order = await self._orders.get(OrderId(order_id))
        if order is None:
            raise NotFoundError
        _ = await self.handle(
            PaymentEvent(
                event_id=f"mock-{uuid7()}",
                type="PAYMENT_CONFIRMED",
                kind=PaymentEventKind.PAID,
                payment_id=order.gateway_payment_id,
                order_id=order.id,
                value=(order.total / order.installments).quantize(CENT),
            )
        )


def _decide(order: Order, event: PaymentEvent) -> OrderStatus | None:
    status = next_status(order.status, event.kind)
    if order.status is OrderStatus.REFUNDED and event.kind is PaymentEventKind.PAID:
        # Contestação ganha, por exemplo: o dinheiro ficou, mas `refunded` é final. Quem decide é o extrato do Asaas.
        logger.warning("paid_event_after_refund", extra={"order_id": str(order.id), "event_id": event.event_id})
    if status is not OrderStatus.PAID:
        return status
    if event.value is None or not matches_expected_value(
        event.value, total=order.total, installments=order.installments
    ):
        logger.error("payment_value_mismatch", extra={"order_id": str(order.id), "event_id": event.event_id})
        return None
    return status


async def _apply(tx: PaymentEventTransaction, order: Order, status: OrderStatus, *, now: datetime) -> None:
    await tx.set_status(order.id, status, paid_at=now if status is OrderStatus.PAID else None)
    if status is OrderStatus.PAID:
        if order.message is not None:
            await tx.publish_mural_entry(MuralEntryId(uuid7()), order.id, at=now)
        for kind in EmailKind:
            # Pago depois de anonimizado, o pedido não tem mais para quem mandar o recibo.
            if kind is EmailKind.GUEST_RECEIPT and order.payer_email is None:
                continue
            await tx.enqueue_email(OutboxId(uuid7()), order.id, kind, at=now)
    elif status is OrderStatus.REFUNDED:
        await tx.remove_mural_entry(order.id)
