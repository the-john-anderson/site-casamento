"""Máquina de estados do pedido. `refunded` é final e nada volta para `pending`."""

from typing import Final

from app.domain.models import OrderStatus, PaymentEventKind

_TRANSITIONS: Final[dict[PaymentEventKind, tuple[frozenset[OrderStatus], OrderStatus]]] = {
    PaymentEventKind.PAID: (
        frozenset({OrderStatus.PENDING, OrderStatus.EXPIRED, OrderStatus.DECLINED}),
        OrderStatus.PAID,
    ),
    PaymentEventKind.EXPIRED: (frozenset({OrderStatus.PENDING}), OrderStatus.EXPIRED),
    PaymentEventKind.DECLINED: (frozenset({OrderStatus.PENDING}), OrderStatus.DECLINED),
    PaymentEventKind.REFUNDED: (frozenset(OrderStatus) - {OrderStatus.REFUNDED}, OrderStatus.REFUNDED),
}


def next_status(current: OrderStatus, kind: PaymentEventKind) -> OrderStatus | None:
    """Devolve o novo status ou `None` quando o evento não muda nada."""
    if kind not in _TRANSITIONS:
        return None
    allowed, target = _TRANSITIONS[kind]
    return target if current in allowed else None
