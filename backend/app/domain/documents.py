"""Validação de CPF e cartão. Só os dígitos verificadores: nada aqui guarda ou devolve o valor recebido."""

import re
from typing import TYPE_CHECKING, Final

if TYPE_CHECKING:
    from datetime import datetime

_CPF_LENGTH: Final = 11
_CPF_RE: Final = re.compile(r"\d{11}", re.ASCII)
_CARD_RE: Final = re.compile(r"\d{13,19}", re.ASCII)
_MASTERCARD_RE: Final = re.compile(r"5[1-5]\d{14}|2(?:22[1-9]|2[3-9]\d|[3-6]\d{2}|7[01]\d|720)\d{12}", re.ASCII)
# Estes prefixos com cara de Visa são da Elo.
_VISA_RE: Final = re.compile(r"(?!40117[89]|431274|438935|451416|457393|45763[12])4\d{12}(?:\d{3}){0,2}", re.ASCII)
_LUHN_MAX_DIGIT: Final = 9


def _cpf_check_digit(digits: str) -> str:
    weights = range(len(digits) + 1, 1, -1)
    remainder = sum(int(digit) * weight for digit, weight in zip(digits, weights, strict=True)) * 10 % 11
    return str(remainder % 10)


def is_valid_cpf(value: str) -> bool:
    if not _CPF_RE.fullmatch(value) or len(set(value)) == 1:
        return False
    first = _cpf_check_digit(value[:9])
    return value[9:_CPF_LENGTH] == first + _cpf_check_digit(value[:9] + first)


def is_valid_card_number(value: str) -> bool:
    if not _CARD_RE.fullmatch(value) or len(set(value)) == 1:
        return False
    total = 0
    for index, char in enumerate(reversed(value)):
        digit = int(char) * (1 + index % 2)
        total += digit - _LUHN_MAX_DIGIT if digit > _LUHN_MAX_DIGIT else digit
    return total % 10 == 0


def is_visa_or_mastercard(number: str) -> bool:
    return bool(_VISA_RE.fullmatch(number) or _MASTERCARD_RE.fullmatch(number))


def is_card_expired(*, month: int, year: int, now: datetime) -> bool:
    return (year, month) < (now.year, now.month)
