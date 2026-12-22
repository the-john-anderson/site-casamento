from datetime import UTC, datetime
from decimal import Decimal
from typing import cast

import pytest
from pydantic import SecretStr, TypeAdapter, ValidationError

from app.domain.documents import is_card_expired, is_valid_card_number, is_valid_cpf, is_visa_or_mastercard
from app.domain.errors import (
    AboveLimitError,
    BelowFloorError,
    InstallmentsInvalidError,
    UnknownItemError,
)
from app.domain.lifecycle import next_status
from app.domain.models import (
    Catalog,
    LineInput,
    OrderStatus,
    PaymentCapabilities,
    PaymentEventKind,
    PlaceOrder,
)
from app.domain.money import Money, format_money, from_cents, to_cents
from app.domain.pricing import (
    check_installments,
    check_total,
    matches_expected_value,
    percent_of,
    price_lines,
)
from tests.factories import VALID_CARD, VALID_CPF, CardFactory, CardPaymentFactory, LineInputFactory, PlaceOrderFactory

_money: TypeAdapter[Decimal] = TypeAdapter(Money)


@pytest.mark.parametrize("raw", ['"50.00"', '"0.01"', '"9999999.99"'])
def test_money_round_trip(raw: str) -> None:
    value = _money.validate_json(raw)
    assert _money.dump_json(value).decode() == raw
    assert from_cents(to_cents(value)) == value


@pytest.mark.parametrize(
    "raw",
    [
        "50.00",
        "50",
        '"50"',
        '"50.0"',
        '"50,00"',
        '"-1.00"',
        '"1e3"',
        '" 1.00"',
        '"12345678.00"',
        "null",
        '"\u0665\u0660.\u0660\u0660"',
    ],
)
def test_money_rejects_anything_but_two_decimals_text(raw: str) -> None:
    with pytest.raises(ValidationError):
        _ = _money.validate_json(raw)


def test_format_money() -> None:
    assert format_money(Decimal(5)) == "5.00"


@pytest.mark.parametrize(
    ("cpf", "valid"),
    [
        (VALID_CPF, True),
        ("52998224724", False),
        ("11111111111", False),
        ("5299822472", False),
        ("529982247\u06625", False),
    ],
)
def test_cpf(cpf: str, *, valid: bool) -> None:
    assert is_valid_cpf(cpf) is valid


@pytest.mark.parametrize(
    ("number", "valid"),
    [(VALID_CARD, True), ("4111111111111112", False), ("0000000000000000", False), ("411111", False)],
)
def test_card_number(number: str, *, valid: bool) -> None:
    assert is_valid_card_number(number) is valid


def test_card_brand_and_expiry() -> None:
    assert is_visa_or_mastercard(VALID_CARD)
    assert is_visa_or_mastercard("5555555555554444")
    assert not is_visa_or_mastercard("378282246310005")
    now = datetime(2027, 5, 29, tzinfo=UTC)
    assert is_card_expired(month=4, year=2027, now=now)
    assert not is_card_expired(month=5, year=2027, now=now)


def test_secrets_never_appear_in_repr_or_validation_errors() -> None:
    order = PlaceOrderFactory.build(payment=CardPaymentFactory.build())
    assert VALID_CPF not in repr(order)
    assert VALID_CARD not in repr(order)
    raw = order.model_dump_json().replace("**********", "4111111111111112")
    with pytest.raises(ValidationError) as caught:
        _ = PlaceOrder.model_validate_json(raw)
    assert "4111111111111112" not in str(caught.value)


@pytest.mark.parametrize("year", ["2020", "1999", "20"])
def test_card_rejects_past_expiry(year: str) -> None:
    with pytest.raises(ValidationError):
        _ = CardFactory.build(expiry_year=year)


def test_order_rejects_repeated_items() -> None:
    line = LineInputFactory.build()
    with pytest.raises(ValidationError):
        _ = PlaceOrderFactory.build(lines=(line, line))


def test_price_lines_marks_overkill(catalog: Catalog) -> None:
    lines = price_lines(
        catalog,
        (
            LineInput(item_id="air-fryer", amount=Decimal("650.00")),
            LineInput(item_id="kit-ifood", amount=Decimal("40.01")),
        ),
    )
    assert [line.overkill for line in lines] == [False, True]
    with pytest.raises(UnknownItemError):
        _ = price_lines(catalog, (LineInput(item_id="nao-existe", amount=Decimal("1.00")),))


def test_percent_rounds_half_up() -> None:
    assert percent_of(Decimal("320.00"), Decimal("3200.00")) == Decimal("10.00")
    assert percent_of(Decimal("0.01"), Decimal("80.00")) == Decimal("0.01")


def test_total_limits(capabilities: PaymentCapabilities) -> None:
    check_total(Decimal("5.00"), capabilities=capabilities, max_total=Decimal("100.00"))
    with pytest.raises(BelowFloorError):
        check_total(Decimal("4.99"), capabilities=capabilities, max_total=Decimal("100.00"))
    with pytest.raises(AboveLimitError):
        check_total(Decimal("100.01"), capabilities=capabilities, max_total=Decimal("100.00"))


def test_installment_rules(capabilities: PaymentCapabilities) -> None:
    capped = capabilities.model_copy(update={"max_installments": 12})
    check_installments(Decimal("60.00"), CardPaymentFactory.build(installments=12), capabilities=capped)
    for total, count in ((Decimal("59.99"), 12), (Decimal("5000.00"), 13)):
        with pytest.raises(InstallmentsInvalidError):
            check_installments(total, CardPaymentFactory.build(installments=count), capabilities=capped)


@pytest.mark.parametrize("number", ["378282246310005", "6362970000457013", "4011780000000006"])
def test_long_installments_need_visa_or_mastercard(capabilities: PaymentCapabilities, number: str) -> None:
    """Amex e Elo, esta também com um número que começa com 4, como os da Visa."""
    total = Decimal("5000.00")
    card = CardFactory.build(number=SecretStr(number))
    check_installments(total, CardPaymentFactory.build(installments=21), capabilities=capabilities)
    check_installments(total, CardPaymentFactory.build(installments=12, card=card), capabilities=capabilities)
    for count in (13, 21):
        with pytest.raises(InstallmentsInvalidError):
            check_installments(
                total, CardPaymentFactory.build(installments=count, card=card), capabilities=capabilities
            )


def test_amounts_that_are_not_decimals_stop_the_calculation(capabilities: PaymentCapabilities) -> None:
    price: object
    for price in (3200.0, 320_000, "3200.00", Decimal("NaN")):
        amount = cast("Decimal", price)
        with pytest.raises(ValidationError):
            _ = percent_of(amount, Decimal("3200.00"))
        with pytest.raises(ValidationError):
            check_total(amount, capabilities=capabilities, max_total=Decimal("50000.00"))


@pytest.mark.parametrize(
    ("value", "total", "installments", "expected"),
    [
        ("100.00", "100.00", 1, True),
        ("99.99", "100.00", 1, False),
        ("33.33", "100.00", 3, True),
        ("33.34", "100.00", 3, True),
        ("8.42", "100.05", 12, True),
        ("8.33", "100.05", 12, True),
        ("8.00", "100.05", 12, False),
        ("100.00", "100.00", 3, False),
    ],
)
def test_event_value(value: str, total: str, installments: int, *, expected: bool) -> None:
    assert matches_expected_value(Decimal(value), total=Decimal(total), installments=installments) is expected


@pytest.mark.parametrize(
    ("current", "kind", "expected"),
    [
        (OrderStatus.PENDING, PaymentEventKind.PAID, OrderStatus.PAID),
        (OrderStatus.EXPIRED, PaymentEventKind.PAID, OrderStatus.PAID),
        (OrderStatus.DECLINED, PaymentEventKind.PAID, OrderStatus.PAID),
        (OrderStatus.PAID, PaymentEventKind.PAID, None),
        (OrderStatus.PAID, PaymentEventKind.EXPIRED, None),
        (OrderStatus.PAID, PaymentEventKind.REFUNDED, OrderStatus.REFUNDED),
        (OrderStatus.REFUNDED, PaymentEventKind.PAID, None),
        (OrderStatus.REFUNDED, PaymentEventKind.REFUNDED, None),
        (OrderStatus.PENDING, PaymentEventKind.IGNORED, None),
    ],
)
def test_lifecycle(current: OrderStatus, kind: PaymentEventKind, expected: OrderStatus | None) -> None:
    assert next_status(current, kind) is expected
