"""Ataques ao filtro do mural: links disfarçados, texto invisível, bidi, zalgo e HTML."""

import re
import unicodedata

import pytest
from hypothesis import assume, example, given
from hypothesis import strategies as st

from app.domain.errors import DomainError, InvalidInputError, MessageRejectedError
from app.domain.moderation import clean_message, clean_nickname

MAX = 280

# Default_Ignorable_Code_Point do Unicode: o navegador não desenha nada no lugar deles.
IGNORABLE = [
    "\u00ad",
    "\u034f",
    "\u061c",
    "\u115f",
    "\u17b4",
    "\u180b",
    "\u180e",
    "\u180f",
    "\u200b",
    "\u200c",
    "\u200d",
    "\u200e",
    "\u202e",
    "\u2060",
    "\u2064",
    "\u2066",
    "\u206f",
    "\u3164",
    "\ufe00",
    "\ufe0d",
    "\ufe0e",
    "\ufe0f",
    "\ufeff",
    "\uffa0",
    "\ufff0",
    "\U0001bca0",
    "\U0001d173",
    "\U000e0001",
    "\U000e0041",
    "\U000e0100",
    "\U000e01ef",
]
BIDI = ["\u200e", "\u200f", "\u061c", *map(chr, range(0x202A, 0x202F)), *map(chr, range(0x2066, 0x206A))]
LOOKALIKES = {
    "s": "sS\uff53\uff33",
    "i": "iI\u0456\u0406\u0399",
    "t": "tT\u0442\u0422\u03a4",
    "e": "eE\u0435\u0415\u0395",
    ".": ".\u3002\uff0e\uff61\u2024",
    "c": "cC\u0441\u0421\u03f2\u03f9\u217d\uff43",
    "o": "oO\u043e\u041e\u03bf\u039f\uff4f",
    "m": "mM\u043c\u041c\u039c\uff4d",
}
WORDS = ["amor", "parabéns", "vocês", "João", "festa", "sogra", "bolo", "saudade"]


def _is_rejected(text: str) -> bool:
    try:
        _ = clean_message(text, max_length=MAX)
    except MessageRejectedError:
        return True
    return False


@given(st.tuples(*(st.sampled_from(LOOKALIKES[char]) for char in "site.com")))
@example(tuple("site.\u0421\u041e\u041c"))
def test_lookalike_letters_do_not_hide_a_link(letters: tuple[str, ...]) -> None:
    assert _is_rejected(f"vem ver {''.join(letters)}")


@given(st.integers(min_value=1, max_value=7), st.sampled_from(IGNORABLE))
def test_invisible_characters_do_not_hide_a_link(position: int, invisible: str) -> None:
    assert _is_rejected("site.com"[:position] + invisible + "site.com"[position:])


@given(st.integers(min_value=1, max_value=8), st.sampled_from("\u0301\u0323\u0335\u0336\u0338\u20d2"))
def test_combining_marks_do_not_hide_a_link(position: int, mark: str) -> None:
    assert _is_rejected("site.com"[:position] + mark + "site.com"[position:])


@given(
    before=st.lists(st.sampled_from(WORDS), max_size=4),
    after=st.lists(st.sampled_from(WORDS), max_size=4),
    link=st.sampled_from(
        ["https://golpe.xyz/pix", "golpe.com", "golpe.com.br", "www.golpe", "bit.ly/x", "golpe.com_", "GOLPE.COM"]
    ),
)
def test_links_are_found_anywhere_in_the_text(before: list[str], after: list[str], link: str) -> None:
    assert _is_rejected(" ".join([*before, link, *after]))


@pytest.mark.parametrize(
    "text",
    [
        "Golpe.Xyz agora",
        "Golpe.App entra",
        "Golpe.Online Pix",
        "golpe.c0m",
        "golpe-ponto-com",
        "golpe_ponto_com",
        *(f"golpe{dot}com" for dot in "\u06d4\u0701\u2027\u2219\u22c5\ua4f8\u02d9\u1427\u16eb\u30fb\uff65"),
        "golpe.\u1d04\u1d0f\u1d0d",
        "golpe.c\u0585m",
        "linktr.ee",
        "golpe.ink",
        "golpe.vc",
        "golpe.vc/pix",
    ],
)
def test_known_disguises_are_refused(text: str) -> None:
    assert _is_rejected(text)
    assert _is_rejected(f"parabéns! {text}")


@pytest.mark.parametrize(
    "text",
    [
        "Felicidades.Com amor",
        "Que festa linda.Com carinho, tia",
        "bolo no ponto com farofa",
        "nota 10.0",
        "te amo.só",
        "parabéns.vc merece",
        "paz • amor • com carinho",
    ],
)
def test_missing_spaces_are_not_links(text: str) -> None:
    assert clean_message(text, max_length=MAX) == text


@given(st.lists(st.sampled_from(WORDS), min_size=1, max_size=20), st.sampled_from([" ", ", ", "! ", "\n", " <3 "]))
def test_ordinary_words_always_pass(words: list[str], separator: str) -> None:
    text = separator.join(words)
    _ = assume(len(text) <= MAX)
    assert clean_message(text, max_length=MAX) == text.strip()


@given(st.text(max_size=400))
@example("a\n \n \n \n \nb")
@example(" \u0301a")
@example("\U0001d159")
def test_whatever_passes_is_safe_to_publish(text: str) -> None:
    try:
        cleaned = clean_message(text, max_length=MAX)
    except DomainError:
        return
    assert cleaned
    assert len(cleaned) <= MAX
    assert cleaned == clean_message(cleaned, max_length=MAX)
    assert unicodedata.is_normalized("NFC", cleaned)
    assert not re.search(r"\n\s*\n\s*\n", cleaned)
    assert not any(char in BIDI for char in cleaned)
    allowed = {"\n", "\u200d"}
    assert not any(unicodedata.category(char) in {"Cc", "Cf", "Cs", "Co"} for char in set(cleaned) - allowed)
    assert not re.search(r"<[!/?]?[a-z]|<!", unicodedata.normalize("NFKC", cleaned), re.IGNORECASE)


@given(st.text(max_size=200))
def test_nicknames_stay_on_one_line(text: str) -> None:
    try:
        cleaned = clean_nickname(text, max_length=40)
    except DomainError:
        return
    if cleaned is None:
        assert not text.strip()
        return
    assert "\n" not in cleaned
    assert 1 <= len(cleaned) <= 40


@pytest.mark.parametrize("invisible", [*IGNORABLE, "\u2800", "\U0001d159"])
def test_a_nickname_cannot_be_invisible(invisible: str) -> None:
    with pytest.raises((MessageRejectedError, InvalidInputError)):
        _ = clean_nickname(invisible * 3, max_length=40)


@pytest.mark.parametrize("control", BIDI)
def test_bidi_controls_never_pass(control: str) -> None:
    assert _is_rejected(f"amo{control} vocês")


@given(st.lists(st.sampled_from("\u0300\u0301\u0302\u0316\u0327\u0334\u0489"), min_size=6, max_size=60))
def test_zalgo_is_refused(marks: list[str]) -> None:
    assert _is_rejected("vocês" + "".join(marks))


@pytest.mark.parametrize(
    "markup",
    [
        "<script>alert(1)</script>",
        "<svg/onload=alert(1)>",
        "<ScRiPt src=//x>",
        "\uff1cimg src=x onerror=alert(1)\uff1e",
        "\ufe64b\ufe65",
        "<?php echo 1",
        "<!DOCTYPE html>",
        "</style><style>*{display:none}",
    ],
)
def test_markup_is_refused(markup: str) -> None:
    assert _is_rejected(f"oi {markup}")


def test_expanding_ligatures_do_not_stall_the_filter() -> None:
    assert clean_message("\ufdfa" * MAX, max_length=MAX)
    assert _is_rejected("\ufdfa" * 200 + " site.com")
