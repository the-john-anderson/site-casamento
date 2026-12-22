import pytest

from app.domain.errors import InvalidInputError, MessageRejectedError
from app.domain.moderation import clean_message, clean_nickname

ACCEPTED = [
    "Parabéns!Que lindo",
    "Contribuí com R$ 50.00",
    "👨‍👩‍👧‍👦 amo vocês ❤️",
    "🙂‍↔️ não acredito",
    "🏳️‍🌈 1️⃣",
    "Felicidades.Com amor, Tia",
    "amo vocês. com carinho, tia",
    "Beijos...com amor",
    "frango no ponto com farofa",
    "te amo.me liga",
    "<3 vocês",
    "Dia 29.05.2027 é nosso",
    "nota 10/10",
    "Vida longa!\n\nBeijos",
]
LINKS = [
    "http://x.y",
    "hxxp://golpe",
    "www.site",
    "site.com",
    "site . com",
    "site . com entra lá",
    "entra em site.com agora",
    "SITE.COM",
    "site.com.br",
    "meusite ponto com",
    "acesse loja ponto com agora",
    "loja ponto com ponto br",
    "site[.]com",
    "site(ponto)com",
    "site dot com",
    "bit.ly/abc",
    "s i t e . c o m",
    "h t t p s : / / a",
    "javascript:alert(1)",
    "fulano@gmail.com",
    "sit\u0435.\u0441om",
    "site\u3002com",
    "chama no te.me",
    "192.168.0.1",
]
HTML = ["<b>oi</b>", "</div>", "<!-- oi", "<img src=x onerror=alert(1)", "\uff1cscript\uff1e"]
UNICODE_ABUSE = [
    "a\u202eb",
    "a\u2066b",
    "a\u200bb",
    "a\u200db",
    "\u200d👩",
    "a\x00b",
    "a\x1bb",
    "a\ufeffb",
    "\u3164\u3164oi",
    "a\u2028b",
    "Z\u0337\u034e\u0318\u0301algo",
    "a\u0335b\u0335c\u0335d\u0335e\u0335f\u0335g\u0335",
    "a\ue000",
    "a\ufdd0",
    "❤\ufe0f\ufe0f",
]


@pytest.mark.parametrize("text", ACCEPTED)
def test_accepts_normal_portuguese(text: str) -> None:
    assert clean_message(text, max_length=280) == text


@pytest.mark.parametrize("text", [*LINKS, *HTML, *UNICODE_ABUSE])
def test_rejects_abuse(text: str) -> None:
    with pytest.raises(MessageRejectedError) as caught:
        _ = clean_message(text, max_length=280)
    assert caught.value.errors[0].field == "message"
    assert text not in caught.value.detail


@pytest.mark.parametrize("text", [*LINKS, *HTML, *UNICODE_ABUSE, "duas\nlinhas"])
def test_nickname_uses_the_same_filter(text: str) -> None:
    with pytest.raises(MessageRejectedError) as caught:
        _ = clean_nickname(text, max_length=280)
    assert caught.value.errors[0].field == "nickname"


def test_normalises_before_counting() -> None:
    decomposed = "e\u0301" * 10
    assert clean_message(decomposed, max_length=10) == "é" * 10
    with pytest.raises(InvalidInputError):
        _ = clean_message(decomposed, max_length=9)


def test_normalises_whitespace() -> None:
    assert clean_message("  oi\u00a0gente\t!\r\n\n\n\nfim ", max_length=280) == "oi gente !\n\nfim"


@pytest.mark.parametrize("text", ["   ", "\n\n", "\u0301"])
def test_rejects_visually_empty_text(text: str) -> None:
    with pytest.raises(InvalidInputError):
        _ = clean_message(text, max_length=280)
