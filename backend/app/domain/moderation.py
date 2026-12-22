"""Filtro de recados e apelidos: normaliza, conta e recusa abuso de Unicode, HTML e links.

A saída é texto puro. Quem exibe (Angular ou e-mail HTML) faz o escape.
"""

import re
import unicodedata
from itertools import pairwise
from typing import Final

from app.domain.errors import FieldError, InvalidInputError, MessageRejectedError

_ZWJ: Final = "\u200d"
_KEYCAP: Final = "\u20e3"
_VARIATION_SELECTORS: Final = frozenset({"\ufe0e", "\ufe0f"})
_SKIN_TONES: Final = frozenset(map(chr, range(0x1F3FB, 0x1F400)))
_ZWJ_ARROWS: Final = frozenset("↔↕")
# Letras e marcas que aparecem como espaço vazio, embora o Unicode não as classifique como formatação.
_INVISIBLE: Final = frozenset(
    "\u034f\u115f\u1160\u17b4\u17b5\u180b\u180c\u180d\u180f\u2800\u3164\uffa0\U0001d159"
) | frozenset(map(chr, [*range(0xFE00, 0xFE0E), *range(0xE0100, 0xE01F0)]))
_FORBIDDEN_CATEGORIES: Final = frozenset({"Cc", "Cf", "Cs", "Co", "Zl", "Zp"})
_EMOJI_PLANE: Final = range(0x1F000, 0x1FB00)
_MAX_STACKED_MARKS: Final = 2
_MIN_SUSPICIOUS_MARKS: Final = 6

_HTML_TAG: Final = re.compile(r"<(?:!|[/?]?[a-z])", re.IGNORECASE)

# Letras de outros alfabetos e versaletes idênticos às latinas, e sinais que parecem um ponto.
_LOOKALIKES: Final = {
    "\u3002": ".",
    "\u00b7": ".",
    "\u06d4": ".",
    "\u0701": ".",
    "\u2027": ".",
    "\u2219": ".",
    "\u22c5": ".",
    "\ua4f8": ".",
    "\u02d9": ".",
    "\u1427": ".",
    "\u16eb": ".",
    "\u30fb": ".",
    "\uff65": ".",
    "\u0585": "o",
    "\u1d04": "c",
    "\u1d0f": "o",
    "\u1d0d": "m",
    "\u0430": "a",
    "\u0435": "e",
    "\u043e": "o",
    "\u03bf": "o",
    "\u0440": "p",
    "\u0441": "c",
    "\u03f2": "c",
    "\u0445": "x",
    "\u0456": "i",
    "\u043c": "m",
    "\u0442": "t",
    "\u04bb": "h",
    "\u051d": "w",
}
_CONFUSABLES: Final = str.maketrans(
    _LOOKALIKES
    | {letter.upper(): latin.upper() for letter, latin in _LOOKALIKES.items() if letter.upper() != letter}
    # Maiúsculas gregas cuja minúscula já não se parece com a letra latina.
    | dict(zip("\u0391\u0395\u0397\u0399\u039c\u039d\u03a1\u03a4\u03a7", "AEHIMNPTX", strict=True))
)
_BRACKETED_DOT: Final = re.compile(r"\s*[\[({]\s*(?:\.|ponto|dot)\s*[\])}]\s*", re.IGNORECASE)

# TLDs que não são palavras em português: "algo.net" é sempre um link.
_TLDS: Final = (
    r"c[o0]m|net|org|br|io|app|dev|xyz|online|shop|store|info|click|biz|club|site|gg|ly|tv|cc|ru|cn|tk|ml|ga|cf|"
    r"uk|us|pt|fr|gov|edu|vip|bet|link|page|web|blog|cloud|tech|bio|wiki|zip|mov|live|email|digital|wtf|"
    r"ee|ink|icu|lat|loan|sbs|cfd|cyou|monster|buzz"
)
# Estes também começam frase ("te amo.me liga"), então só contam no fim do trecho ou antes de um caminho.
_WORD_TLDS: Final = r"me|eu|es|ai|pro|top|fun|art|co|to|be|so|la|vc|space|world|life|win|de|it|in|social|help|lol|xxx"
_LABEL_END: Final = r"(?<=[^\W_])"
_END: Final = r"(?=\s*(?:$|[/:?#,;!)\]}\"']|\.(?:\s|$|br\b)))"

_ALWAYS_LINK: Final = re.compile(
    rf"""
    h\s*[tx]\s*[tx]\s*p\s*s?\s*(?::|/\s*/)
    | \bhttps?\b
    | \b(?:ftp|file|javascript|vbscript|mailto)\s*:\s*[/\w(]
    | \bdata:\s*(?:text|image|application|audio|video|font|multipart)/[a-z]
    | \bw\s*w\s*w\b
    | \bxn--
    | \b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){{3}}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b
    | {_LABEL_END}\.[a-z]{{2,24}}/\S
    | {_LABEL_END}\.(?:{_WORD_TLDS}){_END}
    | {_LABEL_END}\s*\.\s+(?:{_TLDS}){_END}
    | {_LABEL_END}\s+\.\s+(?-i:com|net|org)\b
    | {_LABEL_END}\s*\.\s*com\s*\.\s*br\b
    | {_LABEL_END}\s*\.\s*c\s+o\s+m\b
    | \bdot\s+(?:com|net|org)\b
    | \b(?:ponto|dot)\s+(?:{_TLDS}){_END}
    | \bponto\s+(?:com|net|org)\s+(?:ponto|dot|barra)\b
    """,
    re.IGNORECASE | re.VERBOSE,
)
# "Felicidades.Com amor" é português sem espaço: só "Com", com inicial maiúscula e seguido de palavra, escapa.
_DOMAIN: Final = re.compile(rf"{_LABEL_END}\s*(?<!\.)\.(?P<tld>{_TLDS})(?![^\W_])(?P<next>\s+[^\W\d_])?", re.IGNORECASE)
# "no ponto com farofa" é receita; "lojinha ponto com" é endereço.
_SPELLED_DOMAIN: Final = re.compile(r"\b(?P<word>[^\W_]+)[\s_-]+ponto[\s_-]+(?:com|net|org)\b", re.IGNORECASE)
_WORDS_BEFORE_PONTO: Final = frozenset(
    [
        "o",
        "um",
        "ao",
        "do",
        "no",
        "num",
        "bom",
        "certo",
        "mesmo",
        "nesse",
        "neste",
        "desse",
        "deste",
        "esse",
        "este",
        "outro",
        "cada",
        "seu",
        "meu",
        "único",
        "aquele",
        "naquele",
        "daquele",
        "àquele",
        "tal",
        "exato",
        "alto",
        "algum",
        "qualquer",
        "nenhum",
        "determinado",
    ]
)


def clean_message(raw: str, *, max_length: int) -> str:
    text = _normalise(raw.replace("\r\n", "\n"), field="message", allow_newlines=True)
    text = re.sub(r"\n(?: *\n){2,}", "\n\n", text)
    return _check(text, field="message", max_length=max_length)


def clean_nickname(raw: str, *, max_length: int) -> str:
    text = _normalise(raw, field="nickname", allow_newlines=False)
    return _check(text, field="nickname", max_length=max_length)


def _normalise(raw: str, *, field: str, allow_newlines: bool) -> str:
    text = unicodedata.normalize("NFC", raw)
    text = "".join(" " if char == "\t" or unicodedata.category(char) == "Zs" else char for char in text).strip()
    for index, char in enumerate(text):
        if char == "\n" and allow_newlines:
            continue
        if char == _ZWJ and _joins_emoji(text, index):
            continue
        if _is_forbidden(char):
            raise _rejected(field, "Tire os caracteres invisíveis ou de controle do texto.")
    if _has_stacked_marks(text):
        raise _rejected(field, "Esse texto tem acentos demais empilhados. Nada de invocar entidades no mural.")
    return text


def _check(text: str, *, field: str, max_length: int) -> str:
    if not any(unicodedata.category(char)[0] in "LNPS" for char in text):
        message = "Escreva alguma coisa aqui."
        raise InvalidInputError(errors=(FieldError(field, message),))
    if len(text) > max_length:
        message = f"Use no máximo {max_length} caracteres."
        raise InvalidInputError(errors=(FieldError(field, message),))
    if _HTML_TAG.search(unicodedata.normalize("NFKC", text)):
        raise _rejected(field, "Nada de código HTML por aqui, só texto e carinho.")
    if contains_link(text):
        raise _rejected(field, "Links não são permitidos no mural.")
    return text


def _rejected(field: str, message: str) -> MessageRejectedError:
    return MessageRejectedError(message, errors=(FieldError(field, message),))


def _is_forbidden(char: str) -> bool:
    if char in _INVISIBLE:
        return True
    category = unicodedata.category(char)
    # Emojis mais novos que a tabela Unicode do Python aparecem como não atribuídos (Cn).
    return category in _FORBIDDEN_CATEGORIES or (category == "Cn" and ord(char) not in _EMOJI_PLANE)


def _joins_emoji(text: str, index: int) -> bool:
    before = index - 1
    while before >= 0 and (text[before] in _VARIATION_SELECTORS or text[before] in _SKIN_TONES):
        before -= 1
    return before >= 0 and index + 1 < len(text) and _is_emoji(text[before]) and _is_emoji(text[index + 1])


def _is_emoji(char: str) -> bool:
    return unicodedata.category(char) == "So" or char in _ZWJ_ARROWS or ord(char) in _EMOJI_PLANE


def _has_stacked_marks(text: str) -> bool:
    is_mark = [
        unicodedata.category(char)[0] == "M" and char not in _VARIATION_SELECTORS and char != _KEYCAP for char in text
    ]
    run = 0
    for mark in is_mark:
        run = run + 1 if mark else 0
        if run > _MAX_STACKED_MARKS:
            return True
    total = sum(is_mark)
    duplicated_selector = any(a in _VARIATION_SELECTORS and b in _VARIATION_SELECTORS for a, b in pairwise(text))
    return duplicated_selector or (total >= _MIN_SUSPICIOUS_MARKS and total * 2 > len(text) - total)


def contains_link(text: str) -> bool:
    folded = _fold(text, keep_accents=True)
    if _ALWAYS_LINK.search(folded):
        return True
    # Sem acentos aqui: "site.cọm" engana o olho, e nenhuma palavra acentuada em português vira um destes TLDs.
    if any(not _starts_sentence(match) for match in _DOMAIN.finditer(_fold(text, keep_accents=False))):
        return True
    return any(match["word"].casefold() not in _WORDS_BEFORE_PONTO for match in _SPELLED_DOMAIN.finditer(folded))


def _fold(text: str, *, keep_accents: bool) -> str:
    # Traduz antes e depois: o NFKC troca o sigma lunar grego por outro que já não se parece com "c".
    decomposed = unicodedata.normalize("NFKC" if keep_accents else "NFKD", text.translate(_CONFUSABLES))
    letters = "".join(char for char in decomposed if unicodedata.category(char)[0] != "M")
    return _BRACKETED_DOT.sub(".", letters.translate(_CONFUSABLES))


def _starts_sentence(match: re.Match[str]) -> bool:
    return match["tld"] == "Com" and match["next"] is not None
