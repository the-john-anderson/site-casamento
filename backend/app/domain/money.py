"""Dinheiro: `Decimal` no domínio, string com 2 casas no JSON e centavos inteiros no banco."""

import re
from decimal import Decimal
from typing import Annotated, Final

from pydantic import BeforeValidator, PlainSerializer, WithJsonSchema
from pydantic_core import PydanticCustomError

CENT: Final = Decimal("0.01")
ZERO: Final = Decimal("0.00")
MONEY_PATTERN: Final = r"^\d{1,7}\.\d{2}$"
# Muito acima de qualquer total; existe porque o quantize falha com expoentes enormes.
_MAX: Final = Decimal(10) ** 15
_MONEY_RE: Final = re.compile(r"\d{1,7}\.\d{2}", re.ASCII)


def _parse_money(value: object) -> Decimal:
    if isinstance(value, Decimal) and value.is_finite() and 0 <= value <= _MAX and value == value.quantize(CENT):
        # O abs() troca -0.00 por 0.00.
        return abs(value.quantize(CENT))
    if isinstance(value, str) and _MONEY_RE.fullmatch(value):
        return Decimal(value)
    code = "money_format"
    raise PydanticCustomError(code, 'Use um valor em texto com 2 casas decimais, como "50.00".')


def format_money(value: Decimal) -> str:
    return f"{value:.2f}"


def to_cents(value: Decimal) -> int:
    return int(value.quantize(CENT).scaleb(2))


def from_cents(cents: int) -> Decimal:
    return Decimal(cents).scaleb(-2).quantize(CENT)


Money = Annotated[
    Decimal,
    BeforeValidator(_parse_money),
    PlainSerializer(format_money, return_type=str),
    WithJsonSchema({"type": "string", "pattern": MONEY_PATTERN, "examples": ["50.00"]}),
]
