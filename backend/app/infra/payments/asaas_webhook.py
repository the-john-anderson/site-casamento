"""Traduz o webhook do Asaas para o evento de domínio."""

import logging
from typing import Final
from uuid import UUID

from pydantic import TypeAdapter, ValidationError

from app.domain.errors import InvalidInputError
from app.domain.models import OrderId, PaymentEvent, PaymentEventKind
from app.infra.payments.asaas_schemas import AsaasWebhook, AsaasWebhookPayment

logger = logging.getLogger(__name__)

_KINDS: Final = {
    "PAYMENT_CONFIRMED": PaymentEventKind.PAID,
    "PAYMENT_RECEIVED": PaymentEventKind.PAID,
    "PAYMENT_OVERDUE": PaymentEventKind.EXPIRED,
    "PAYMENT_DELETED": PaymentEventKind.EXPIRED,
    "PAYMENT_REPROVED_BY_RISK_ANALYSIS": PaymentEventKind.DECLINED,
    "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED": PaymentEventKind.DECLINED,
    "PAYMENT_REFUNDED": PaymentEventKind.REFUNDED,
    "PAYMENT_CHARGEBACK_REQUESTED": PaymentEventKind.REFUNDED,
}
_adapter: TypeAdapter[AsaasWebhook] = TypeAdapter(AsaasWebhook)


def parse_webhook(body: bytes) -> PaymentEvent:
    """Corpo ilegível é recusado: a fila do Asaas pausa e guarda o evento, em vez de o pagamento sumir calado."""
    try:
        webhook = _adapter.validate_json(body)
    except ValidationError as exc:
        fields = [".".join(map(str, error["loc"])) for error in exc.errors(include_input=False, include_url=False)]
        logger.exception("webhook_unreadable", extra={"fields": fields})
        raise InvalidInputError from exc
    payment = webhook.payment or AsaasWebhookPayment()
    return PaymentEvent(
        event_id=webhook.id,
        type=webhook.event,
        kind=_KINDS.get(webhook.event, PaymentEventKind.IGNORED),
        payment_id=payment.id,
        installment_id=payment.installment,
        order_id=_order_id(payment.external_reference),
        value=payment.value,
    )


def _order_id(reference: str | None) -> OrderId | None:
    """Cobranças criadas à mão no painel do Asaas têm outra referência, ou nenhuma."""
    try:
        return OrderId(UUID(reference)) if reference else None
    except ValueError:
        return None
