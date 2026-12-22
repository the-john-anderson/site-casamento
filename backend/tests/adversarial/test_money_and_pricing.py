"""Propriedades de dinheiro e preço: nenhum centavo aparece, some ou muda de mão."""

import re
from decimal import Decimal
from typing import TYPE_CHECKING

import pytest
from hypothesis import example, given
from hypothesis import strategies as st
from pydantic import SecretStr, TypeAdapter, ValidationError

from app.domain.documents import is_valid_card_number, is_valid_cpf
from app.domain.errors import InstallmentsInvalidError
from app.domain.models import CardPayment, LineInput, PaymentEvent
from app.domain.money import Money, format_money, from_cents, to_cents
from app.domain.pricing import (
    check_installments,
    matches_expected_value,
    percent_of,
    price_lines,
    sum_lines,
)
from tests.factories import VALID_CARD, CardFactory, CardPaymentFactory, PaymentEventFactory

if TYPE_CHECKING:
    from app.domain.models import Catalog, PaymentCapabilities

_money: TypeAdapter[Decimal] = TypeAdapter(Money)
_MAX_CENTS = 999_999_999

cents = st.integers(min_value=0, max_value=_MAX_CENTS)
installment_counts = st.integers(min_value=2, max_value=21)


@given(cents)
def test_cents_survive_every_representation(value: int) -> None:
    amount = from_cents(value)
    assert to_cents(amount) == value
    assert _money.validate_json(_money.dump_json(amount)) == amount
    assert re.fullmatch(r"[0-9]{1,7}\.[0-9]{2}", format_money(amount))


@given(st.one_of(st.text(max_size=14), st.from_regex(r"[-+]?\d{1,8}[.,eE]?\d{0,3}\s?", fullmatch=True)))
@example("NaN")
@example("Infinity")
@example("1e3")
@example("50.00\n")
@example("0x10.00")
@example("1_0.00")
def test_only_two_decimal_ascii_text_is_money(text: str) -> None:
    if re.fullmatch(r"[0-9]{1,7}\.[0-9]{2}", text):
        assert format_money(_money.validate_python(text)) == format_money(Decimal(text))
        return
    with pytest.raises(ValidationError):
        _ = _money.validate_python(text)


@given(st.one_of(st.decimals(), st.floats(), st.integers(), st.booleans(), st.none()))
@example(Decimal("1e40"))
@example(Decimal("-0.00"))
@example(Decimal("sNaN"))
def test_other_types_are_refused_cleanly(value: object) -> None:
    try:
        amount = _money.validate_python(value)
    except ValidationError:
        return
    assert isinstance(value, Decimal)
    assert amount == value
    assert not format_money(amount).startswith("-")


@given(st.data())
def test_total_is_the_exact_sum_of_the_lines(catalog: Catalog, data: st.DataObject) -> None:
    items = data.draw(st.lists(st.sampled_from(catalog.items), min_size=1, unique_by=lambda item: item.id))
    amounts = data.draw(st.lists(cents.filter(bool), min_size=len(items), max_size=len(items)))
    lines = price_lines(
        catalog,
        tuple(
            LineInput(item_id=item.id, amount=from_cents(amount)) for item, amount in zip(items, amounts, strict=True)
        ),
    )
    assert to_cents(sum_lines(lines)) == sum(amounts)
    for line, item in zip(lines, items, strict=True):
        assert line.price == item.price
        assert line.overkill is (line.amount > item.price)
        # Um centavo acima do preço já é overkill, mas pode arredondar para 100.00%.
        assert not line.overkill or percent_of(line.amount, line.price) >= 100


@given(total=cents, count=installment_counts)
def test_no_installment_below_the_floor(capabilities: PaymentCapabilities, total: int, count: int) -> None:
    amount = from_cents(total)
    payment = CardPaymentFactory.build(installments=count)
    allowed = count <= capabilities.max_installments and amount >= capabilities.min_installment * count
    if allowed:
        check_installments(amount, payment, capabilities=capabilities)
        return
    with pytest.raises(InstallmentsInvalidError):
        check_installments(amount, payment, capabilities=capabilities)


@given(total=st.integers(min_value=1000, max_value=5_000_000), count=installment_counts)
def test_event_value_accepts_the_split_and_nothing_much_smaller(total: int, count: int) -> None:
    base = total // count
    for share in (base, total - base * (count - 1)):
        assert matches_expected_value(from_cents(share), total=from_cents(total), installments=count)
    for wrong in (0, base - count - 1, base + 2 * count + 1):
        value = Decimal(wrong).scaleb(-2)
        assert not matches_expected_value(value, total=from_cents(total), installments=count)


@given(value=st.decimals(), count=st.integers(min_value=1, max_value=21))
@example(value=Decimal("1e9999999"), count=3)
@example(value=Decimal("-1e9999999"), count=3)
@example(value=Decimal("sNaN"), count=1)
def test_hostile_event_values_never_crash(value: Decimal, count: int) -> None:
    matched = matches_expected_value(value, total=Decimal("100.00"), installments=count)
    assert not matched or 0 < value <= 100


@pytest.mark.parametrize("value", ['"NaN"', "NaN", "Infinity", '"-Infinity"', '"sNaN"'])
def test_events_without_a_finite_value_are_not_events(value: str) -> None:
    raw = PaymentEventFactory.build(value=None).model_dump_json().replace('"value":null', f'"value":{value}')
    assert value in raw
    with pytest.raises(ValidationError):
        _ = PaymentEvent.model_validate_json(raw)


@given(st.integers(min_value=0, max_value=15), st.integers(min_value=1, max_value=9))
def test_any_single_wrong_card_digit_is_caught(position: int, shift: int) -> None:
    digit = str((int(VALID_CARD[position]) + shift) % 10)
    assert not is_valid_card_number(VALID_CARD[:position] + digit + VALID_CARD[position + 1 :])


@given(st.text(max_size=24))
def test_documents_never_crash_on_arbitrary_text(text: str) -> None:
    accepted = is_valid_cpf(text) or is_valid_card_number(text)
    assert not accepted or (text.isascii() and text.isdigit())


@pytest.mark.parametrize(
    "changes",
    [
        {"cvv": SecretStr("12")},
        {"cvv": SecretStr("\u0661\u0662\u0663")},
        {"number": SecretStr("4111 1111 1111 1111")},
        {"expiry_month": "13"},
        {"expiry_month": "00"},
        {"expiry_year": "2026\n"},
        {"holder_name": "MARIA\u202eAVLIS"},
        {"holder_name": "MARIA\r\nX-Header: 1"},
    ],
)
def test_malformed_cards_are_refused(changes: dict[str, object]) -> None:
    fields = CardFactory.build().model_dump() | changes
    with pytest.raises(ValidationError):
        _ = CardPayment.model_validate(CardPaymentFactory.build().model_dump() | {"card": fields})
