"""Remove dados pessoais e segredos de qualquer valor antes de ele virar log."""

import re
from collections.abc import Iterable, Mapping
from typing import Final, cast

from app.domain.documents import is_valid_card_number

REDACTED: Final = "[REDACTED]"

# Comparadas sem maiúsculas, "_" nem "-".
_SENSITIVE_KEYS: Final = (
    "cpf",
    "cnpj",
    "card",
    "cvv",
    "ccv",
    "expiry",
    "holder",
    "payer",
    "fullname",
    "nickname",
    "phone",
    "postalcode",
    "address",
    "clientip",
    "remoteip",
    "token",
    "secret",
    "password",
    "authorization",
    "cookie",
    "apikey",
    "jwt",
    "assertion",
    "fingerprint",
    "idempotencykey",
    "email",
)
_SAFE_KEYS: Final = frozenset({"emailid"})

# Letra ou hífen antes costuma ser pedaço de UUID; "_" e "cpf" colados ao número, não.
_NUMBER_START: Final = r"(?:(?<![\w-])|(?<=_)|(?<=[cC][pP][fF]))"
_CPF: Final = re.compile(_NUMBER_START + r"\d{3}[. ]?\d{3}[. ]?\d{3}[- ]?\d{2}(?![\w-])", re.ASCII)
_DIGIT_RUN: Final = re.compile(_NUMBER_START + r"\d(?:[ ./-]?\d){12,}+", re.ASCII)
_CARD_LENGTHS: Final = range(13, 20)
# Sequências maiores saem inteiras: conferir cada pedaço de uma URL de 8 mil dígitos travaria o servidor.
_MAX_DIGIT_RUN: Final = 64
# E textos maiores do que isto perdem toda sequência longa de dígitos, sem conferir nenhuma: são muitas de uma vez.
_MAX_CHECKED_TEXT: Final = 2048
_EMAIL: Final = re.compile(r"[\w.!#$%&'*+/=?^`{|}~-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+")
_SECRETS: Final = re.compile(
    r"\$aact_[\w.:$=+/-]+"  # chave do Asaas
    r"|\bre_\w{8,}"  # chave do Resend
    # JWT. Só começa no início de um trecho: recomeçar a cada "eyJ" custaria o quadrado do tamanho do texto.
    r"|(?<![\w-])(?=[\w-]*?eyJ)[\w-]++\.[\w-]++\.[\w-]*+"
    r"|(?i:\bbearer\s+)[\w.~+/=-]+"
    r"|(?i:\b(?:order_token|access_token|asaas-access-token|authorization)\b[\"']?\s*[=:]\s*[\"']?)[^\s\"',;]+",
    re.ASCII,
)


def redact_text(text: str) -> str:
    text = _SECRETS.sub(REDACTED, text)
    text = _DIGIT_RUN.sub(_redact_card if len(text) <= _MAX_CHECKED_TEXT else REDACTED, text)
    text = _CPF.sub(REDACTED, text)
    return _EMAIL.sub(REDACTED, text)


def redact(value: object) -> object:
    """Percorre dicionários e listas; objetos desconhecidos são logados pelo `str` já filtrado."""
    match value:
        case None | bool() | float():
            return value
        case int():
            digits = str(value)
            return value if redact_text(digits) == digits else REDACTED
        case str():
            return redact_text(value)
        case Mapping():
            return {
                redact_text(str(key)): redact_field(str(key), item)
                for key, item in cast("Mapping[object, object]", value).items()
            }
        case list() | tuple() | set() | frozenset():
            return [redact(item) for item in cast("Iterable[object]", value)]
        case _:
            return redact_text(str(value))


def redact_field(key: str, value: object) -> object:
    folded = key.casefold().replace("_", "").replace("-", "")
    if value is not None and folded not in _SAFE_KEYS and any(name in folded for name in _SENSITIVE_KEYS):
        return REDACTED
    return redact(value)


def _redact_card(match: re.Match[str]) -> str:
    """O cartão pode vir grudado na validade e no CVV, então procura dentro da sequência toda."""
    digits = re.sub(r"\D", "", match[0])
    has_card = len(digits) > _MAX_DIGIT_RUN or any(
        is_valid_card_number(digits[start : start + length])
        for length in _CARD_LENGTHS
        for start in range(len(digits) - length + 1)
    )
    return REDACTED if has_card else match[0]
