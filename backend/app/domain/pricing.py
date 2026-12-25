"""Regras de valor: totais, piso do gateway, teto por pedido, parcelas e percentual."""

from decimal import ROUND_HALF_UP, Decimal
from typing import Final

from pydantic import ConfigDict, validate_call

from app.domain.documents import is_visa_or_mastercard
from app.domain.errors import (
    AboveLimitError,
    BelowFloorError,
    FieldError,
    InstallmentsInvalidError,
    UnknownItemError,
)
from app.domain.models import (
    CardPayment,
    Catalog,
    LineInput,
    OrderLine,
    PaymentCapabilities,
    PixPayment,
)
from app.domain.money import CENT, ZERO, format_money

# Nas contas que decidem valores, um float ou um inteiro em centavos falha na hora em vez de virar outro preço.
_STRICT: Final = ConfigDict(strict=True, hide_input_in_errors=True)


def price_lines(catalog: Catalog, lines: tuple[LineInput, ...]) -> tuple[OrderLine, ...]:
    priced: list[OrderLine] = []
    for index, line in enumerate(lines):
        item = catalog.item(line.item_id)
        if item is None:
            raise UnknownItemError(errors=(FieldError(f"lines.{index}.item_id", "Item desconhecido."),))
        priced.append(OrderLine(item_id=item.id, name=item.name, amount=line.amount, price=item.price))
    return tuple(priced)


def sum_lines(lines: tuple[OrderLine, ...]) -> Decimal:
    return sum((line.amount for line in lines), ZERO)


@validate_call(config=_STRICT)
def percent_of(amount: Decimal, price: Decimal) -> Decimal:
    return (amount * 100 / price).quantize(CENT, rounding=ROUND_HALF_UP)


@validate_call(config=_STRICT)
def check_total(total: Decimal, *, capabilities: PaymentCapabilities, max_total: Decimal) -> None:
    if total < capabilities.min_charge:
        message = f"O valor mínimo para pagar é R$ {_brl(capabilities.min_charge)}."
        raise BelowFloorError(message)
    if total > max_total:
        message = f"O valor máximo por pedido é R$ {_brl(max_total)}."
        raise AboveLimitError(message)


def check_installments(total: Decimal, payment: PixPayment | CardPayment, *, capabilities: PaymentCapabilities) -> None:
    if not isinstance(payment, CardPayment) or payment.installments == 1:
        return
    count = payment.installments
    if count > capabilities.max_installments:
        message = f"O parcelamento vai até {capabilities.max_installments}x."
        raise _installments_error(message)
    if total / count < capabilities.min_installment:
        message = f"Cada parcela precisa ter pelo menos R$ {_brl(capabilities.min_installment)}."
        raise _installments_error(message)
    any_brand = capabilities.max_installments_other_brands
    if count > any_brand and not is_visa_or_mastercard(payment.card.number.get_secret_value()):
        message = f"Este cartão permite parcelar em até {any_brand}x. Escolha um número menor de parcelas."
        raise _installments_error(message)


def matches_expected_value(value: Decimal, *, total: Decimal, installments: int) -> bool:
    """Confere o valor de um evento.

    No parcelado o Asaas joga a sobra do arredondamento em uma parcela, então a diferença é de até 1 centavo por
    parcela. Sem `validate_call`: o valor vem de fora, e um NaN precisa dar `False`, não uma exceção.
    """
    # O teto também evita estouro na conta com um expoente absurdo vindo de fora.
    if not value.is_finite() or not 0 < value <= total:
        return False
    if installments == 1:
        return value == total
    return abs(value - total / installments) <= CENT * installments


def _installments_error(message: str) -> InstallmentsInvalidError:
    return InstallmentsInvalidError(message, errors=(FieldError("payment.installments", message),))


def _brl(value: Decimal) -> str:
    return format_money(value).replace(".", ",")
