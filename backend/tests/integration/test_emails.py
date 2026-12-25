import logging
import re
from datetime import UTC, datetime
from decimal import Decimal
from typing import TYPE_CHECKING
from uuid import uuid7

import httpx
import pytest
from pydantic import SecretStr

from app.domain.errors import EmailDeliveryError
from app.domain.models import EmailKind, EmailMessage, ImmortalTier, OrderId, OutboxEmail, OutboxId, PaymentMethod
from app.infra.email.composer import ThemedEmailComposer
from app.infra.email.services import MockEmailService, ResendEmailService
from tests.adversarial.production import running_production
from tests.adversarial.support import order_id_of
from tests.factories import OrderFactory
from tests.fake_http import FakeHttp, Reply, body_of, reply

if TYPE_CHECKING:
    from pathlib import Path

pytestmark = pytest.mark.anyio

ROUTE = "POST /emails"
COUPLE = ("john@example.com", "laila@example.com")
COMPOSER = ThemedEmailComposer(couple_emails=COUPLE)


def _queued(kind: EmailKind) -> OutboxEmail:
    return OutboxEmail(
        id=OutboxId(uuid7()), order_id=OrderId(uuid7()), kind=kind, attempts=0, created_at=datetime.now(UTC)
    )


def _message() -> EmailMessage:
    message = COMPOSER.compose(_queued(EmailKind.GUEST_RECEIPT), OrderFactory.build())
    assert message is not None
    return message


def test_receipt_is_sober_symbolic_and_not_fiscal() -> None:
    composer = ThemedEmailComposer(
        couple_emails=COUPLE,
        site_url="https://casamento.example.com",
        contact_email="privacidade@casamento.example.com",
    )
    order = OrderFactory.build(
        immortal_tier=ImmortalTier.GOLD,
        immortal_total=Decimal("50.00"),
        gifts_total=Decimal("1234.50"),
        method=PaymentMethod.CREDIT_CARD,
        installments=3,
        paid_at=datetime(2027, 5, 2, 1, 5, tzinfo=UTC),
    )
    receipt = composer.compose(_queued(EmailKind.GUEST_RECEIPT), order)
    assert receipt is not None
    assert receipt.to == ("maria@example.com",)
    assert "Recibo" in receipt.subject
    assert "Nota Fiscal" not in receipt.subject
    privacy_link = '<a href="https://casamento.example.com/privacidade">https://casamento.example.com/privacidade</a>'
    assert privacy_link in receipt.html
    for body in (receipt.html, receipt.text):
        assert "Nota Fiscal" not in body
        assert "contribuição simbólica em dinheiro" in body
        assert "não é documento fiscal" in body
        assert "privacidade@casamento.example.com" in body
        assert "https://casamento.example.com/privacidade" in body
        assert "Sofá da Soneca Lendária" in body
        assert "Recado Imortal Dourado" in body
        assert "R$ 1.284,50" in body
        assert "Cartão de crédito em 3x, 01/05/2027 às 22:05" in body
        assert str(order.id) in body


@pytest.mark.parametrize(
    ("tier", "name", "price"),
    [
        (ImmortalTier.COMMON, "Recado Comum", "1,00"),
        (ImmortalTier.GOLD, "Recado Imortal Dourado", "50,00"),
        (ImmortalTier.LEGENDARY, "Modo Lendário", "100,00"),
    ],
)
def test_both_emails_name_the_message_level(tier: ImmortalTier, name: str, price: str) -> None:
    total = Decimal(price.replace(",", "."))
    order = OrderFactory.build(immortal_tier=tier, immortal_total=total)
    for kind in EmailKind:
        email = COMPOSER.compose(_queued(kind), order)
        assert email is not None
        assert f"{name}: R$ {price}" in email.text
        assert f"Total: R$ {320 + int(total)},00" in email.text
        assert "Tia do Pavê" in email.text


def test_the_receipt_only_links_to_the_configured_address() -> None:
    """O que o convidado digita nunca vira link, e sem configuração o recibo não promete contato nenhum."""
    order = OrderFactory.build(payer_name="Maria https://golpe.example")
    plain = COMPOSER.compose(_queued(EmailKind.GUEST_RECEIPT), order)
    assert plain is not None
    assert "<a " not in plain.html
    for absent in ("Dúvidas", "Política", "None"):
        assert absent not in plain.text
    composer = ThemedEmailComposer(couple_emails=COUPLE, site_url="https://casamento.example.com")
    linked = composer.compose(_queued(EmailKind.GUEST_RECEIPT), order)
    assert linked is not None
    assert linked.html.count("<a ") == 1
    assert '<a href="https://casamento.example.com/privacidade">' in linked.html


async def test_the_configured_contact_reaches_the_guest(tmp_path: Path) -> None:
    contact = {"site_url": "https://casamento.example.com/", "contact_email": "privacidade@casamento.example.com"}
    async with running_production(tmp_path, **contact) as shop:
        _ = await shop.webhook("PAYMENT_CONFIRMED", order_id_of(await shop.order()))
        bodies = [body_of(await shop.next_email()) for _ in EmailKind]
    (receipt,) = [body for body in bodies if body["to"] == ["maria@example.com"]]
    for text in ("https://casamento.example.com/privacidade", "privacidade@casamento.example.com"):
        assert text in str(receipt["text"])
        assert text in str(receipt["html"])


@pytest.mark.parametrize("name", ["Ganhou acesse golpe.com", "https://golpe.example Maria", "Pix: bit.ly/abc"])
def test_a_payer_name_never_carries_an_address(name: str) -> None:
    """O recibo sai do domínio do casal para um endereço que ninguém conferiu: seria isca perfeita de golpe."""
    order = OrderFactory.build(payer_name=name, nickname=None, message=None, immortal_tier=ImmortalTier.NONE)
    receipt = COMPOSER.compose(_queued(EmailKind.GUEST_RECEIPT), order)
    alert = COMPOSER.compose(_queued(EmailKind.COUPLE_ALERT), order)
    assert receipt is not None
    assert alert is not None
    for text in (receipt.subject, receipt.text, receipt.html, alert.subject, alert.text, alert.html):
        assert not re.search(r"golpe|bit\.ly|https?://", text)
    assert "Olá." in receipt.text
    assert "Alguém que pôs um endereço de site no lugar do nome enviou um presente" in alert.text


def test_emails_handle_without_message_anonymous_and_anonymized_orders() -> None:
    without_message = OrderFactory.build(
        immortal_tier=ImmortalTier.NONE, immortal_total=Decimal("0.00"), nickname=None, message=None
    )
    receipt = COMPOSER.compose(_queued(EmailKind.GUEST_RECEIPT), without_message)
    alert = COMPOSER.compose(_queued(EmailKind.COUPLE_ALERT), without_message)
    assert receipt is not None
    assert alert is not None
    assert "mural" not in receipt.text
    assert "Recado" not in receipt.text
    assert alert.subject == "Novo presente: R$ 320,00 de Maria da Silva"
    assert "/admin" not in alert.text

    anonymous = OrderFactory.build(immortal_tier=ImmortalTier.COMMON, immortal_total=Decimal("1.00"), nickname=None)
    anon_receipt = COMPOSER.compose(_queued(EmailKind.GUEST_RECEIPT), anonymous)
    anon_alert = COMPOSER.compose(_queued(EmailKind.COUPLE_ALERT), anonymous)
    assert anon_receipt is not None
    assert anon_alert is not None
    assert "assinatura Anônimo" in anon_receipt.text
    assert "Recado Comum: R$ 1,00" in anon_receipt.text
    assert "Assinatura no mural: Anônimo" in anon_alert.text

    anonymized = OrderFactory.build(
        payer_name=None,
        payer_email=None,
        nickname=None,
        message=None,
        anonymized_at=datetime(2027, 5, 2, 12, 0, tzinfo=UTC),
    )
    assert COMPOSER.compose(_queued(EmailKind.GUEST_RECEIPT), anonymized) is None
    scrubbed_alert = COMPOSER.compose(_queued(EmailKind.COUPLE_ALERT), anonymized)
    assert scrubbed_alert is not None
    assert scrubbed_alert.subject == "Novo presente: R$ 321,00"
    assert "já tinham sido apagados" in scrubbed_alert.text
    assert "Maria" not in scrubbed_alert.text


@pytest.mark.parametrize(
    ("method", "label"), [(PaymentMethod.PIX, "Pagamento: Pix"), (PaymentMethod.CREDIT_CARD, "à vista")]
)
def test_payment_labels(method: PaymentMethod, label: str) -> None:
    receipt = COMPOSER.compose(_queued(EmailKind.GUEST_RECEIPT), OrderFactory.build(message=None, method=method))
    assert receipt is not None
    assert label in receipt.text
    assert "mural" not in receipt.text


def test_couple_alert_escapes_everything_the_guest_wrote() -> None:
    order = OrderFactory.build(
        nickname="<b>Tia</b>", payer_name='"Maria" & <i>Cia</i>', message="linha 1\n<script>alert(1)</script>"
    )
    alert = COMPOSER.compose(_queued(EmailKind.COUPLE_ALERT), order)
    assert alert is not None
    assert alert.to == COUPLE
    assert alert.subject == "Novo presente: R$ 321,00 de <b>Tia</b>"
    assert "linha 1<br>&lt;script&gt;alert(1)&lt;/script&gt;" in alert.html
    assert "&lt;b&gt;Tia&lt;/b&gt;" in alert.html
    assert "&quot;Maria&quot; &amp; &lt;i&gt;Cia&lt;/i&gt;" in alert.html
    for raw in ("<b>", "<i>", "<script"):
        assert raw not in alert.html
    assert "<script>alert(1)</script>" in alert.text


def test_no_alert_without_recipients() -> None:
    composer = ThemedEmailComposer(couple_emails=())
    assert composer.compose(_queued(EmailKind.COUPLE_ALERT), OrderFactory.build()) is None


def test_composed_emails_respect_editorial_rules() -> None:
    """Nenhum e-mail gerado pelo site pode mencionar divórcio, separação, ex, pensão, avó nem nota fiscal."""
    forbidden = re.compile(
        r"(?i)(?<!\w)(?:div[oó]rci\w*|separaç\w+|separad\w+|separar\w*|ex|pens(?:ão|ões)"
        r"|(?:bis)?av[óô]s?|v[óô]|vov[óô]s?|vovozinh\w+|nota\s+fiscal)(?!\w)"
    )
    composer = ThemedEmailComposer(
        couple_emails=COUPLE,
        site_url="https://casamento.example.com",
        contact_email="privacidade@casamento.example.com",
    )
    orders = (
        OrderFactory.build(
            immortal_tier=ImmortalTier.NONE, immortal_total=Decimal("0.00"), nickname=None, message=None
        ),
        OrderFactory.build(immortal_tier=ImmortalTier.COMMON, immortal_total=Decimal("1.00"), nickname=None),
        OrderFactory.build(immortal_tier=ImmortalTier.GOLD, immortal_total=Decimal("50.00")),
        OrderFactory.build(immortal_tier=ImmortalTier.LEGENDARY, immortal_total=Decimal("100.00")),
        OrderFactory.build(
            payer_name=None,
            payer_email=None,
            nickname=None,
            message=None,
            anonymized_at=datetime(2027, 5, 2, 12, 0, tzinfo=UTC),
        ),
    )
    for order in orders:
        for kind in EmailKind:
            composed = composer.compose(_queued(kind), order)
            if composed is None:
                continue
            for part in (composed.subject, composed.text, composed.html):
                assert forbidden.findall(part) == []


async def test_resend_request() -> None:
    api = FakeHttp({ROUTE: [reply(200, {"id": "email_1"})]})
    message = _message()
    service = ResendEmailService(client=api.client(), api_key=SecretStr("re_chave"), sender="Loja <a@example.com>")
    await service.send(message)
    (request,) = api.requests
    assert str(request.url) == "https://api.resend.com/emails"
    assert request.headers["authorization"] == "Bearer re_chave"
    assert request.headers["idempotency-key"] == str(message.id)
    assert body_of(request) == {
        "from": "Loja <a@example.com>",
        "to": ["maria@example.com"],
        "subject": message.subject,
        "html": message.html,
        "text": message.text,
    }


@pytest.mark.parametrize(
    ("answer", "retryable"),
    [
        (httpx.ConnectError("sem rede"), True),
        (httpx.ReadTimeout("demorou"), True),
        (reply(429), True),
        (reply(409), True),
        (reply(500), True),
        # Chave trocada ou domínio por verificar: o defeito é da conta, e a mensagem sai depois do conserto.
        (reply(401), True),
        (reply(403), True),
        (reply(422), False),
    ],
)
async def test_resend_failures(answer: Reply, *, retryable: bool) -> None:
    api = FakeHttp({ROUTE: [answer]})
    service = ResendEmailService(client=api.client(), api_key=SecretStr("re_chave"), sender="a@example.com")
    with pytest.raises(EmailDeliveryError) as caught:
        await service.send(_message())
    assert caught.value.retryable is retryable


async def test_mock_logs_only_kind_and_id(caplog: pytest.LogCaptureFixture) -> None:
    message = _message()
    with caplog.at_level(logging.INFO):
        await MockEmailService().send(message)
    (record,) = caplog.records
    logged = str(vars(record))
    assert str(message.id) in logged
    assert "maria@example.com" not in logged
    assert "Maria" not in logged
