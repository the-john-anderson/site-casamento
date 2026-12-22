import logging
from datetime import UTC, datetime
from decimal import Decimal
from uuid import uuid7

import httpx
import pytest
from pydantic import SecretStr

from app.domain.errors import EmailDeliveryError
from app.domain.models import EmailKind, EmailMessage, ImmortalTier, OrderId, OutboxEmail, OutboxId, PaymentMethod
from app.infra.email.composer import ThemedEmailComposer
from app.infra.email.services import MockEmailService, ResendEmailService
from tests.factories import OrderFactory
from tests.fake_http import FakeHttp, Reply, body_of, reply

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


def test_receipt_is_themed_and_says_it_is_a_joke() -> None:
    order = OrderFactory.build(
        immortal_tier=ImmortalTier.GOLD,
        immortal_total=Decimal("50.00"),
        gifts_total=Decimal("1234.50"),
        method=PaymentMethod.CREDIT_CARD,
        installments=3,
        paid_at=datetime(2027, 5, 2, 1, 5, tzinfo=UTC),
    )
    receipt = COMPOSER.compose(_queued(EmailKind.GUEST_RECEIPT), order)
    assert receipt is not None
    assert receipt.to == ("maria@example.com",)
    assert "Nota Fiscal da Poké Mart" in receipt.subject
    for body in (receipt.html, receipt.text):
        assert "sem nenhum valor fiscal" in body
        assert "Sofá da Soneca Lendária" in body
        assert "Recado Imortal Dourado" in body
        assert "R$ 1.284,50" in body
        assert "Cartão de crédito em 3x, 01/05/2027 às 22:05" in body
        assert str(order.id) in body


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
    assert alert.subject == "Presente novo: R$ 320,00 de <b>Tia</b>"
    assert "linha 1<br>&lt;script&gt;alert(1)&lt;/script&gt;" in alert.html
    assert "&lt;b&gt;Tia&lt;/b&gt;" in alert.html
    assert "&quot;Maria&quot; &amp; &lt;i&gt;Cia&lt;/i&gt;" in alert.html
    for raw in ("<b>", "<i>", "<script"):
        assert raw not in alert.html
    assert "<script>alert(1)</script>" in alert.text


def test_no_alert_without_recipients() -> None:
    composer = ThemedEmailComposer(couple_emails=())
    assert composer.compose(_queued(EmailKind.COUPLE_ALERT), OrderFactory.build()) is None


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
