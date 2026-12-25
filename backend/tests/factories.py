"""Fábricas de dados válidos. Os testes mudam só o campo que interessa."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Final
from uuid import uuid7

from polyfactory.factories.pydantic_factory import ModelFactory
from pydantic import SecretStr

from app.domain.models import (
    PRIVACY_VERSION,
    Billing,
    Card,
    CardPayment,
    ChargeState,
    ImmortalTier,
    LineInput,
    Order,
    OrderId,
    OrderLine,
    OrderStatus,
    Payer,
    PaymentEvent,
    PaymentEventKind,
    PaymentMethod,
    PixPayment,
    PlaceOrder,
)

VALID_CPF: Final = "52998224725"
VALID_CARD: Final = "4111111111111111"
DECLINED_CARD: Final = "4000000000000002"
AMBIGUOUS_CARD: Final = "4000000000000044"

type Json = dict[str, object]

# O pedido padrão tem recado comum: R$ 320,00 em presentes mais R$ 1,00.
WITHOUT_MESSAGE: Final[Json] = {"immortal_tier": "none", "message": None, "nickname": None}


class LineInputFactory(ModelFactory[LineInput]):
    item_id = "sofa-soneca"
    amount = Decimal("320.00")


class PayerFactory(ModelFactory[Payer]):
    full_name = "Maria da Silva"
    cpf = SecretStr(VALID_CPF)
    email = "maria@example.com"


class CardFactory(ModelFactory[Card]):
    holder_name = "MARIA DA SILVA"
    number = SecretStr(VALID_CARD)
    expiry_month = "05"
    expiry_year = "2090"
    cvv = SecretStr("123")


class BillingFactory(ModelFactory[Billing]):
    postal_code = "01001000"
    address_number = "123"
    phone = "11999999999"


class CardPaymentFactory(ModelFactory[CardPayment]):
    installments = 1
    card = CardFactory
    billing = BillingFactory


class PlaceOrderFactory(ModelFactory[PlaceOrder]):
    immortal_tier = ImmortalTier.COMMON
    message = "Felicidades!"
    nickname = "Tia do Pavê"
    privacy_version = PRIVACY_VERSION
    expected_total = None

    @classmethod
    def lines(cls) -> tuple[LineInput, ...]:
        return (LineInputFactory.build(),)

    @classmethod
    def payer(cls) -> Payer:
        return PayerFactory.build()

    @classmethod
    def payment(cls) -> PixPayment:
        return PixPayment(method="pix")


class OrderFactory(ModelFactory[Order]):
    status = OrderStatus.PENDING
    charge_state = ChargeState.IN_FLIGHT
    nickname = "Tia do Pavê"
    message = "Felicidades!"
    immortal_tier = ImmortalTier.COMMON
    lines = (
        OrderLine(
            item_id="sofa-soneca",
            name="Sofá da Soneca Lendária",
            amount=Decimal("320.00"),
            price=Decimal("3200.00"),
        ),
    )
    gifts_total = Decimal("320.00")
    immortal_total = Decimal("1.00")
    method = PaymentMethod.PIX
    installments = 1
    payer_name = "Maria da Silva"
    payer_email = "maria@example.com"
    gateway_payment_id = None
    gateway_installment_id = None
    pix = None
    created_at = datetime(2027, 5, 1, 12, 0, tzinfo=UTC)
    paid_at = None
    privacy_version = PRIVACY_VERSION
    privacy_accepted_at = datetime(2027, 5, 1, 12, 0, tzinfo=UTC)
    anonymized_at = None

    @classmethod
    def id(cls) -> OrderId:
        return OrderId(uuid7())


class PaymentEventFactory(ModelFactory[PaymentEvent]):
    type = "PAYMENT_CONFIRMED"
    kind = PaymentEventKind.PAID
    payment_id = None
    installment_id = None
    value = Decimal("321.00")

    @classmethod
    def event_id(cls) -> str:
        return f"evt_{uuid7()}"

    @classmethod
    def order_id(cls) -> OrderId:
        return OrderId(uuid7())


def pix_payload(**changes: object) -> Json:
    payload: Json = {
        "immortal_tier": "common",
        "message": "Felicidades!",
        "nickname": "Tia do Pavê",
        "privacy_version": PRIVACY_VERSION,
        "lines": [{"item_id": "sofa-soneca", "amount": "320.00"}],
        "payer": {"full_name": "Maria da Silva", "cpf": VALID_CPF, "email": "maria@example.com"},
        "payment": {"method": "pix"},
    }
    return payload | changes


def card_payment(number: str = VALID_CARD, installments: int = 1) -> Json:
    return {
        "method": "credit_card",
        "installments": installments,
        "card": {
            "holder_name": "MARIA DA SILVA",
            "number": number,
            "expiry_month": "05",
            "expiry_year": "2090",
            "cvv": "123",
        },
        "billing": {"postal_code": "01001000", "address_number": "123", "phone": "11999999999"},
    }
