"""Limites exatos e textos do domínio. Cada caso aqui nasceu de uma mutação que nenhum outro teste percebia."""

from decimal import Decimal
from typing import TYPE_CHECKING

import pytest
from pydantic import TypeAdapter, ValidationError

from app.domain.documents import is_valid_card_number, is_valid_cpf
from app.domain.errors import (
    AboveLimitError,
    BelowFloorError,
    DomainError,
    EmailDeliveryError,
    InstallmentsInvalidError,
    InvalidInputError,
    MessageRejectedError,
    NotFoundError,
    PaymentUnavailableError,
    PrivacyOutdatedError,
    RateLimitedError,
    UnknownItemError,
)
from app.domain.models import Card, ImmortalTier, LineInput, Payer, PixPayment
from app.domain.moderation import clean_message, clean_nickname
from app.domain.money import Money
from app.domain.pricing import (
    check_installments,
    check_total,
    matches_expected_value,
    percent_of,
    price_lines,
    sum_lines,
)
from tests.factories import CardFactory, CardPaymentFactory, PayerFactory

if TYPE_CHECKING:
    from collections.abc import Callable

    from app.domain.models import Catalog, PaymentCapabilities

_money: TypeAdapter[Decimal] = TypeAdapter(Money)

INVISIBLE = "Tire os caracteres invisíveis ou de controle do texto."
STACKED = "Este texto tem acentos empilhados demais. Use a acentuação normal."
MARKUP = "O texto não pode ter código HTML."
LINK = "Links não são permitidos no mural. Se for só um ponto final, deixe um espaço depois dele."


@pytest.mark.parametrize("cpf", ["12345671300", "12345670240"])
def test_a_cpf_remainder_of_ten_becomes_zero(cpf: str) -> None:
    """O resto 10 cai no primeiro dígito verificador de um e no segundo do outro."""
    assert is_valid_cpf(cpf)


def test_a_nine_that_is_not_doubled_counts_as_nine() -> None:
    assert is_valid_card_number("4539578763621486")
    assert not is_valid_card_number("4539578763621485")


def _error(model: type[Card | Payer], fields: dict[str, object]) -> tuple[str, str]:
    with pytest.raises(ValidationError) as caught:
        _ = model.model_validate(fields)
    (error,) = caught.value.errors()
    return error["type"], error["msg"]


# A API só repete ao convidado o texto dos erros cujo código conhece.
@pytest.mark.parametrize(
    ("field", "value", "code", "text"),
    [
        ("holder_name", "\u200b", "plain_text", "Preencha este campo sem caracteres especiais invisíveis."),
        ("number", "4111111111111112", "card_number", "Número de cartão inválido."),
        ("cvv", "12a", "cvv", "Código de segurança inválido."),
        ("expiry_year", "2020", "card_expired", "Este cartão está vencido."),
    ],
)
def test_card_errors_have_a_stable_code_and_text(field: str, value: str, code: str, text: str) -> None:
    fields = _json_fields(CardFactory.build(), number="4111111111111111", cvv="123")
    assert _error(Card, fields | {field: value}) == (code, text)


def test_cpf_errors_have_a_stable_code_and_text() -> None:
    fields = _json_fields(PayerFactory.build(), cpf="52998224724")
    assert _error(Payer, fields) == ("cpf", "CPF inválido. Confira os 11 números.")


def _json_fields(model: Card | Payer, **secrets: str) -> dict[str, object]:
    fields: dict[str, object] = model.model_dump()
    return fields | secrets


def test_a_four_digit_cvv_is_accepted() -> None:
    fields = _json_fields(CardFactory.build(), number="4111111111111111", cvv="1234")
    assert Card.model_validate(fields).cvv.get_secret_value() == "1234"


def test_money_limits_and_text() -> None:
    for value in (Decimal(0), Decimal(10) ** 15):
        assert _money.validate_python(value) == value
    with pytest.raises(ValidationError) as caught:
        _ = _money.validate_python("5")
    (error,) = caught.value.errors()
    assert error["type"] == "money_format"
    assert error["msg"] == 'Use um valor em texto com 2 casas decimais, como "50.00".'


def test_errors_carry_what_the_layers_above_read() -> None:
    assert (NotFoundError().detail, str(NotFoundError())) == (NotFoundError.default_detail,) * 2
    assert (NotFoundError("Sumiu.").detail, str(NotFoundError("Sumiu."))) == ("Sumiu.",) * 2
    assert not PaymentUnavailableError().charge_possible
    unavailable = PaymentUnavailableError("Fora do ar.", charge_possible=True)
    assert (unavailable.detail, unavailable.charge_possible) == ("Fora do ar.", True)
    assert RateLimitedError().retry_after == 60
    limited = RateLimitedError("Calma.", retry_after=7)
    assert (limited.detail, limited.retry_after) == ("Calma.", 7)
    # Sem dizer nada, ninguém pode concluir que não houve cobrança.
    assert [error.not_charged for error in (NotFoundError(), unavailable, limited)] == [False] * 3
    assert RateLimitedError(not_charged=True).not_charged
    assert PrivacyOutdatedError().not_charged
    delivery = EmailDeliveryError("http_500", retryable=True)
    assert (delivery.reason, str(delivery), delivery.retryable) == ("http_500", "http_500", True)


def test_immortal_prices(catalog: Catalog) -> None:
    prices = {tier: str(catalog.immortal_price(tier)) for tier in ImmortalTier}
    assert prices == {
        ImmortalTier.NONE: "0.00",
        ImmortalTier.COMMON: "1.00",
        ImmortalTier.GOLD: "50.00",
        ImmortalTier.LEGENDARY: "100.00",
    }


def test_the_unknown_line_is_pointed_out(catalog: Catalog) -> None:
    lines = tuple(LineInput(item_id=item_id, amount=Decimal("1.00")) for item_id in ("sofa-soneca", "nao-existe"))
    with pytest.raises(UnknownItemError) as caught:
        _ = price_lines(catalog, lines)
    assert caught.value.errors == (("lines.1.item_id", "Item desconhecido."),)
    assert str(sum_lines(())) == "0.00"


def test_half_a_hundredth_rounds_up() -> None:
    assert percent_of(Decimal("0.01"), Decimal("200.00")) == Decimal("0.01")


def test_total_limits_are_inclusive_and_explained(capabilities: PaymentCapabilities) -> None:
    limit = Decimal("100.00")
    check_total(limit, capabilities=capabilities, max_total=limit)
    with pytest.raises(BelowFloorError, match=r"^O valor mínimo para pagar é R\$ 5,00\.$"):
        check_total(Decimal("4.99"), capabilities=capabilities, max_total=limit)
    with pytest.raises(AboveLimitError, match=r"^O valor máximo por pedido é R\$ 100,00\.$"):
        check_total(Decimal("100.01"), capabilities=capabilities, max_total=limit)


def test_paying_at_once_has_no_installment_rules(capabilities: PaymentCapabilities) -> None:
    for payment in (PixPayment(method="pix"), CardPaymentFactory.build(installments=1)):
        check_installments(Decimal("1.00"), payment, capabilities=capabilities)


def test_installment_errors_point_to_the_field(capabilities: PaymentCapabilities) -> None:
    amex = _json_fields(CardFactory.build(), number="378282246310005", cvv="1234")
    capped = capabilities.model_copy(update={"max_installments": 12})
    with_amex = {
        count: CardPaymentFactory.build(installments=count, card=Card.model_validate(amex)) for count in (12, 13)
    }
    check_installments(Decimal("5000.00"), with_amex[12], capabilities=capabilities)
    cases = (
        ("5000.00", CardPaymentFactory.build(installments=13), capped, "O parcelamento vai até 12x."),
        (
            "9.99",
            CardPaymentFactory.build(installments=2),
            capabilities,
            "Cada parcela precisa ter pelo menos R$ 5,00.",
        ),
        (
            "5000.00",
            with_amex[13],
            capabilities,
            "Este cartão permite parcelar em até 12x. Escolha um número menor de parcelas.",
        ),
    )
    for total, payment, allowed, text in cases:
        with pytest.raises(InstallmentsInvalidError) as caught:
            check_installments(Decimal(total), payment, capabilities=allowed)
        assert caught.value.detail == text
        assert caught.value.errors == (("payment.installments", text),)
        assert "Visa" not in caught.value.detail
        assert "Mastercard" not in caught.value.detail


@pytest.mark.parametrize(
    ("value", "total", "installments", "expected"),
    [("50.02", "100.00", 2, True), ("50.03", "100.00", 2, False), ("0.00", "0.10", 12, False)],
)
def test_the_installment_tolerance_is_exact(value: str, total: str, installments: int, *, expected: bool) -> None:
    assert matches_expected_value(Decimal(value), total=Decimal(total), installments=installments) is expected


@pytest.mark.parametrize(
    ("text", "error", "message"),
    [
        ("a\u200bb", MessageRejectedError, INVISIBLE),
        ("a\u0335\u0335\u0335", MessageRejectedError, STACKED),
        ("<b>oi", MessageRejectedError, MARKUP),
        ("golpe.com", MessageRejectedError, LINK),
        ("\u0301", InvalidInputError, "Escreva alguma coisa aqui."),
        ("a" * 41, InvalidInputError, "Use no máximo 40 caracteres."),
    ],
)
@pytest.mark.parametrize(("clean", "field"), [(clean_message, "message"), (clean_nickname, "nickname")])
def test_refusals_say_what_to_fix(
    clean: Callable[..., str | None], field: str, text: str, error: type[DomainError], message: str
) -> None:
    with pytest.raises(error) as caught:
        _ = clean(text, max_length=40)
    assert caught.value.errors == ((field, message),)
    assert caught.value.detail == (message if error is MessageRejectedError else error.default_detail)


@pytest.mark.parametrize(
    "text",
    [
        "\U0001f469\u200d\U0001f469",
        "\u2764\ufe0f\u200d\U0001f525",
        "vq\u0323\u0301z",
        "q\u0335" * 6 + "a" * 6,
    ],
)
def test_emoji_and_accents_at_the_limit_pass(text: str) -> None:
    assert clean_message(text, max_length=40) == text


@pytest.mark.parametrize(
    "text",
    [
        "\U0001f469\u200d",
        "\U0001f3fb\u200d\U0001f469",
        "\U0001f469\u200d\U0001f469 a\u202eb",
        "oi\na\u202eb",
        "q\u0335" * 6,
    ],
)
def test_emoji_and_accents_past_the_limit_do_not(text: str) -> None:
    with pytest.raises(MessageRejectedError):
        _ = clean_message(text, max_length=40)
