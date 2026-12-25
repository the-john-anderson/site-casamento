import json
import re
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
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
    PRIVACY_VERSION,
    Catalog,
    ImmortalTier,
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
from tests.factories import (
    VALID_CARD,
    VALID_CPF,
    WITHOUT_MESSAGE,
    CardFactory,
    CardPaymentFactory,
    LineInputFactory,
    PlaceOrderFactory,
    pix_payload,
)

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


def _luhn(prefix: str, *, length: int = 16) -> str:
    body = prefix.ljust(length - 1, "0")
    total = 0
    for index, char in enumerate(reversed(body), start=1):
        digit = int(char) * (1 + index % 2)
        total += digit - 9 if digit > 9 else digit
    return body + str((10 - total % 10) % 10)


def test_card_brand_and_expiry() -> None:
    assert is_visa_or_mastercard(VALID_CARD)
    assert is_visa_or_mastercard("5555555555554444")
    assert not is_visa_or_mastercard("378282246310005")
    now = datetime(2027, 5, 29, tzinfo=UTC)
    assert is_card_expired(month=4, year=2027, now=now)
    assert not is_card_expired(month=5, year=2027, now=now)


@pytest.mark.parametrize(
    ("number", "eligible"),
    [
        # Visa (13, 16 e 19 dígitos)
        (_luhn("400000", length=13), True),
        (_luhn("411111", length=16), True),
        (_luhn("401177", length=16), True),
        (_luhn("499999", length=19), True),
        # Mastercard: 510000-559999 e 222100-272099 (fronteiras exatas)
        (_luhn("509999"), False),
        (_luhn("510000"), True),
        (_luhn("559999"), True),
        (_luhn("560000"), False),
        (_luhn("222099"), False),
        (_luhn("222100"), True),
        (_luhn("250000"), True),
        (_luhn("272099"), True),
        (_luhn("272100"), False),
        # Todos os 8 BINs da Elo começando com 4
        (_luhn("401178"), False),
        (_luhn("401179"), False),
        (_luhn("431274"), False),
        (_luhn("438935"), False),
        (_luhn("451416"), False),
        (_luhn("457393"), False),
        (_luhn("457631"), False),
        (_luhn("457632"), False),
        # Outras faixas Elo, Amex, Hipercard, Diners e Discover
        (_luhn("504175"), False),
        (_luhn("506699"), False),
        (_luhn("506778"), False),
        (_luhn("509000"), False),
        (_luhn("636297"), False),
        (_luhn("650485"), False),
        (_luhn("340000", length=15), False),
        (_luhn("378282", length=15), False),
        (_luhn("606282"), False),
        (_luhn("384100"), False),
        (_luhn("384140"), False),
        (_luhn("384160"), False),
        (_luhn("360000", length=14), False),
        (_luhn("601100"), False),
    ],
)
def test_bin_ranges_decide_long_installments(capabilities: PaymentCapabilities, number: str, *, eligible: bool) -> None:
    assert is_valid_card_number(number)
    assert is_visa_or_mastercard(number) is eligible
    card = CardFactory.build(number=SecretStr(number))
    check_installments(
        Decimal("5000.00"), CardPaymentFactory.build(installments=12, card=card), capabilities=capabilities
    )
    if eligible:
        check_installments(
            Decimal("5000.00"), CardPaymentFactory.build(installments=21, card=card), capabilities=capabilities
        )
    else:
        with pytest.raises(InstallmentsInvalidError) as caught:
            check_installments(
                Decimal("5000.00"), CardPaymentFactory.build(installments=13, card=card), capabilities=capabilities
            )
        assert number[:6] not in caught.value.detail
        assert "Visa" not in caught.value.detail
        assert "Mastercard" not in caught.value.detail


def test_every_bin_has_an_answer() -> None:
    """Todos os prefixos de seis dígitos: além de 12x, só Visa e Mastercard, sem a Elo que começa com 4."""
    elo = {401178, 401179, 431274, 438935, 451416, 457393, 457631, 457632}
    visa = set(range(400_000, 500_000)) - elo
    mastercard = {*range(222_100, 272_100), *range(510_000, 560_000)}
    accepted = {prefix for prefix in range(1_000_000) if is_visa_or_mastercard(f"{prefix:06}0000000000")}
    assert accepted == visa | mastercard


def test_the_length_also_tells_the_brand() -> None:
    sizes = range(12, 21)
    assert [size for size in sizes if is_visa_or_mastercard("4".ljust(size, "0"))] == [13, 16, 19]
    assert [size for size in sizes if is_visa_or_mastercard("51".ljust(size, "0"))] == [16]


def test_the_frontend_asks_for_the_same_version_of_the_terms() -> None:
    """Se as duas divergirem, o servidor recusa todos os pedidos, e recarregar a página não resolve."""
    source = Path(__file__).parents[3] / "frontend" / "src" / "app" / "core" / "legal" / "legal.ts"
    declared = re.search(
        r"export const PRIVACY_VERSION[^=]*=\s*['\"]([^'\"]+)['\"]", source.read_text(encoding="utf-8")
    )
    assert declared
    assert declared[1] == PRIVACY_VERSION


@pytest.mark.parametrize(
    "changes",
    [
        {"immortal_tier": "silver"},
        {"immortal_tier": None},
        {"message": ""},
        {"message": "a" * 2001},
        {"nickname": "a" * 2001},
        {"privacy_version": None},
        {"privacy_version": ""},
        {"privacy_version": "1" * 65},
    ],
)
def test_malformed_message_fields_are_refused(changes: dict[str, object]) -> None:
    assert PlaceOrder.model_validate_json(json.dumps(pix_payload())).nickname
    with pytest.raises(ValidationError) as caught:
        _ = PlaceOrder.model_validate_json(json.dumps(pix_payload(**changes)))
    assert {str(error["loc"][0]) for error in caught.value.errors()} == set(changes)


def test_an_order_is_without_message_unless_it_says_otherwise() -> None:
    plain = {field: value for field, value in pix_payload().items() if field not in WITHOUT_MESSAGE}
    order = PlaceOrder.model_validate_json(json.dumps(plain))
    assert (order.immortal_tier, order.message, order.nickname) == (ImmortalTier.NONE, None, None)


def test_the_catalog_sells_the_three_messages_from_cheap_to_expensive(catalog: Catalog) -> None:
    common, gold, legendary = catalog.immortal_tiers
    names, prices = "exatamente três, nesta ordem: common, gold e legendary", "precisa subir a cada nível"
    same = {"price": gold.price}
    for offers, problem in (
        ((), names),
        ((common, gold), names),
        ((gold, common, legendary), names),
        ((common, gold, legendary, legendary), names),
        ((common.model_copy(update=same), gold, legendary), prices),
        ((common, gold, legendary.model_copy(update=same)), prices),
    ):
        with pytest.raises(ValidationError, match=problem):
            _ = Catalog(
                categories=catalog.categories,
                items=catalog.items,
                chips=catalog.chips,
                default_percent=catalog.default_percent,
                immortal_tiers=offers,
            )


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
