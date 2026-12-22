"""Gateway de mentira para desenvolvimento e testes. Proibido em produção pela configuração."""

from datetime import UTC, datetime
from typing import Final

from app.domain.errors import PaymentAmbiguousError, PaymentDeclinedError
from app.domain.models import (
    CardPayment,
    Charge,
    Order,
    OrderId,
    PaymentCapabilities,
    PaymentMethod,
    PixCode,
    PlaceOrder,
)
from app.infra.payments.dates import end_of_day_utc, pix_due_date
from app.infra.payments.qr_placeholder import placeholder_qr_base64

DECLINED_SUFFIX: Final = "0002"
AMBIGUOUS_SUFFIX: Final = "0044"


class MockPaymentGateway:
    def __init__(self, capabilities: PaymentCapabilities) -> None:
        self._capabilities: PaymentCapabilities = capabilities
        self.charges: dict[OrderId, Charge] = {}

    @property
    def capabilities(self) -> PaymentCapabilities:
        return self._capabilities

    async def create_charge(self, order: Order, command: PlaceOrder, *, client_ip: str) -> Charge:
        del client_ip
        number = command.payment.card.number.get_secret_value() if isinstance(command.payment, CardPayment) else ""
        if number.endswith(DECLINED_SUFFIX):
            raise PaymentDeclinedError
        charge = Charge(
            payment_id=f"pay_mock_{order.id.hex}",
            installment_id=f"ins_mock_{order.id.hex}" if order.installments > 1 else None,
            pix=_pix_code(order) if order.method is PaymentMethod.PIX else None,
        )
        self.charges[order.id] = charge
        if number.endswith(AMBIGUOUS_SUFFIX):
            raise PaymentAmbiguousError
        return charge

    async def find_charge(self, order: Order) -> Charge | None:
        return self.charges.get(order.id)


def _pix_code(order: Order) -> PixCode:
    payload = f"POKEMART-SIMULADO-NAO-PAGAR-{order.id.hex}"
    return PixCode(
        qr_code_base64=placeholder_qr_base64(payload),
        copy_paste=payload,
        expires_at=end_of_day_utc(pix_due_date(datetime.now(UTC))),
    )
