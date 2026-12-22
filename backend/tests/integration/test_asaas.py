import asyncio
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Final, override

import httpx
import pytest
import time_machine
from pydantic import SecretStr, TypeAdapter

from app.domain.errors import (
    InvalidInputError,
    PaymentAmbiguousError,
    PaymentDeclinedError,
    PaymentUnavailableError,
)
from app.domain.models import Order, PaymentEventKind, PaymentMethod, PlaceOrder
from app.infra.config import SplitRule
from app.infra.payments.asaas import AsaasPaymentGateway
from app.infra.payments.asaas_webhook import parse_webhook
from tests.factories import VALID_CARD, VALID_CPF, CardPaymentFactory, OrderFactory, PlaceOrderFactory
from tests.fake_http import FakeHttp, Reply, body_of, errors, number_text, reply

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator

    from app.domain.models import PaymentCapabilities

pytestmark = pytest.mark.anyio

CUSTOMERS: Final = "POST /v3/customers"
PAYMENTS: Final = "POST /v3/payments"
SEARCH: Final = "GET /v3/payments"
QR_CODE: Final = "GET /v3/payments/pay_1/pixQrCode"
API_KEY: Final = "chave-de-teste-do-asaas"
IP: Final = "203.0.113.7"
QR_BODY: Final = {
    "success": True,
    "encodedImage": "iVBORw0KGgo=",
    "payload": "00020126",
    "expirationDate": "2027-05-02 23:59:59",
}


@dataclass
class Checkout:
    """Um pedido e a API de mentira que vai recebê-lo."""

    api: FakeHttp
    gateway: AsaasPaymentGateway
    order: Order
    command: PlaceOrder

    async def charge(self) -> object:
        return await self.gateway.create_charge(self.order, self.command, client_ip=IP)


def _checkout(
    capabilities: PaymentCapabilities,
    *,
    installments: int = 0,
    split: tuple[SplitRule, ...] = (),
    **replies: Reply,
) -> Checkout:
    """`installments=0` é Pix. As respostas seguem o caminho feliz, menos as que o teste trocar."""
    api = FakeHttp(
        {
            CUSTOMERS: [replies.get("customers", reply(200, {"object": "customer", "id": "cus_1"}))],
            PAYMENTS: [replies.get("payments", reply(200, {"id": "pay_1", "installment": None, "value": 320}))],
            SEARCH: [replies.get("search", reply(200, {"data": []}))],
            QR_CODE: [replies.get("qr_code", reply(200, QR_BODY))],
        }
    )
    gateway = AsaasPaymentGateway(
        client=api.client(),
        base_url="https://api-sandbox.asaas.com",
        api_key=SecretStr(API_KEY),
        capabilities=capabilities,
        split=split,
    )
    if not installments:
        return Checkout(api, gateway, OrderFactory.build(), PlaceOrderFactory.build())
    order = OrderFactory.build(method=PaymentMethod.CREDIT_CARD, installments=installments)
    command = PlaceOrderFactory.build(payment=CardPaymentFactory.build(installments=installments))
    return Checkout(api, gateway, order, command)


@time_machine.travel(datetime(2027, 5, 2, 1, 30, tzinfo=UTC), tick=False)
async def test_pix_charge(capabilities: PaymentCapabilities) -> None:
    checkout = _checkout(capabilities)
    charge = await checkout.gateway.create_charge(checkout.order, checkout.command, client_ip=IP)
    assert charge.payment_id == "pay_1"
    assert charge.pix is not None
    assert charge.pix.copy_paste == "00020126"
    # 23:59:59 em São Paulo.
    assert charge.pix.expires_at == datetime(2027, 5, 3, 2, 59, 59, tzinfo=UTC)

    customer, payment, qr_code = checkout.api.requests
    assert body_of(customer) == {
        "name": "Maria da Silva",
        "cpfCnpj": VALID_CPF,
        "email": "maria@example.com",
        "externalReference": str(checkout.order.id),
        "notificationDisabled": True,
    }
    assert body_of(payment) == {
        "customer": "cus_1",
        "billingType": "PIX",
        # Em São Paulo ainda é dia 1º, então amanhã é dia 2.
        "dueDate": "2027-05-02",
        "externalReference": str(checkout.order.id),
        "description": "Presente de casamento - John & Laila",
        "value": 320,
    }
    assert number_text(payment, "value") == "320.00"
    assert qr_code.content == b""
    for request in checkout.api.requests:
        assert request.headers["access_token"] == API_KEY
        assert request.headers["user-agent"] == "pokemart-casamento/1.0"
        assert request.url.host == "api-sandbox.asaas.com"


async def test_single_card_charge(capabilities: PaymentCapabilities) -> None:
    checkout = _checkout(capabilities, installments=1)
    charge = await checkout.gateway.create_charge(checkout.order, checkout.command, client_ip=IP)
    assert charge.pix is None
    (request,) = checkout.api.sent(PAYMENTS)
    body = body_of(request)
    assert body["billingType"] == "CREDIT_CARD"
    assert body["remoteIp"] == IP
    assert body["creditCard"] == {
        "holderName": "MARIA DA SILVA",
        "number": VALID_CARD,
        "expiryMonth": "05",
        "expiryYear": "2090",
        "ccv": "123",
    }
    assert body["creditCardHolderInfo"] == {
        "name": "Maria da Silva",
        "email": "maria@example.com",
        "cpfCnpj": VALID_CPF,
        "postalCode": "01001000",
        "addressNumber": "123",
        "phone": "11999999999",
    }
    assert body["value"] == 320
    assert "installmentCount" not in body
    timeouts = TypeAdapter(dict[str, float]).validate_python(request.extensions["timeout"])
    assert timeouts["read"] >= 60


async def test_installments_send_only_the_total(capabilities: PaymentCapabilities) -> None:
    paid = reply(200, {"id": "pay_1", "installment": "ins_1", "value": 106.67})
    checkout = _checkout(capabilities, installments=3, payments=paid)
    charge = await checkout.gateway.create_charge(checkout.order, checkout.command, client_ip=IP)
    assert (charge.payment_id, charge.installment_id) == ("pay_1", "ins_1")
    (request,) = checkout.api.sent(PAYMENTS)
    body = body_of(request)
    assert body["installmentCount"] == 3
    assert number_text(request, "totalValue") == "320.00"
    assert not {"value", "installmentValue"} & set(body)


async def test_split_is_sent_as_exact_numbers(capabilities: PaymentCapabilities) -> None:
    split = (
        SplitRule(wallet_id="carteira-a", percentual_value=Decimal("12.5")),
        SplitRule(wallet_id="carteira-b", fixed_value=Decimal("0.1")),
    )
    checkout = _checkout(capabilities, split=split)
    _ = await checkout.charge()
    (request,) = checkout.api.sent(PAYMENTS)
    assert body_of(request)["split"] == [
        {"walletId": "carteira-a", "percentualValue": 12.5},
        {"walletId": "carteira-b", "fixedValue": 0.1},
    ]
    assert number_text(request, "fixedValue") == "0.1"


async def test_fixed_split_is_the_total_of_all_installments(capabilities: PaymentCapabilities) -> None:
    """O Asaas repassaria um `fixedValue` a cada parcela: R$ 50 em 12x virariam R$ 600."""
    split = (
        SplitRule(wallet_id="carteira-a", percentual_value=Decimal("12.5")),
        SplitRule(wallet_id="carteira-b", fixed_value=Decimal(50)),
    )
    for installments, name in ((12, "totalFixedValue"), (1, "fixedValue")):
        checkout = _checkout(capabilities, installments=installments, split=split)
        _ = await checkout.charge()
        (request,) = checkout.api.sent(PAYMENTS)
        assert body_of(request)["split"] == [
            {"walletId": "carteira-a", "percentualValue": 12.5},
            {"walletId": "carteira-b", name: 50},
        ]


@pytest.mark.parametrize(
    "code", ["invalid_creditCard", "invalid_creditCardNumber", "invalid_ccv", "invalid_holderInfo", "not_authorized"]
)
async def test_card_declines(capabilities: PaymentCapabilities, code: str) -> None:
    checkout = _checkout(capabilities, installments=1, payments=errors(code))
    with pytest.raises(PaymentDeclinedError):
        _ = await checkout.charge()


@pytest.mark.parametrize(
    ("payments", "charge_possible"),
    [
        (errors("invalid_value"), False),
        (errors("invalid_split"), False),
        (errors("invalid_environment", status=401), False),
        (errors("forbidden", status=403), False),
        (errors("too_many", status=429), False),
        (httpx.ConnectError("sem rede"), False),
        (httpx.ConnectTimeout("sem rede"), False),
        (reply(408), True),
        (reply(302), True),
        (reply(500), True),
        (httpx.Response(502, text="<html>"), True),
    ],
)
async def test_payment_failures_say_whether_a_charge_may_exist(
    capabilities: PaymentCapabilities, payments: Reply, *, charge_possible: bool
) -> None:
    checkout = _checkout(capabilities, installments=1, payments=payments)
    with pytest.raises(PaymentUnavailableError) as caught:
        _ = await checkout.charge()
    assert caught.value.charge_possible is charge_possible


@pytest.mark.parametrize(
    "payments",
    [
        httpx.ReadTimeout("demorou"),
        httpx.WriteError("caiu"),
        httpx.RemoteProtocolError("caiu"),
        httpx.DecodingError("gzip quebrado"),
        reply(200, {"sem": "id"}),
        httpx.Response(200, text="não é JSON"),
    ],
)
async def test_unknown_outcomes_are_ambiguous(capabilities: PaymentCapabilities, payments: Reply) -> None:
    checkout = _checkout(capabilities, installments=1, payments=payments)
    with pytest.raises(PaymentAmbiguousError):
        _ = await checkout.charge()


@pytest.mark.parametrize(
    ("customers", "error"),
    [
        (errors("invalid_cpfCnpj"), PaymentDeclinedError),
        (errors("invalid_email"), PaymentDeclinedError),
        (errors("invalid_action"), PaymentUnavailableError),
        (errors("invalid_environment", status=401), PaymentUnavailableError),
        (reply(500), PaymentUnavailableError),
        (reply(200, {}), PaymentUnavailableError),
        (httpx.ReadTimeout("demorou"), PaymentUnavailableError),
    ],
)
async def test_customer_failures_never_reach_the_charge(
    capabilities: PaymentCapabilities, customers: Reply, error: type[Exception]
) -> None:
    checkout = _checkout(capabilities, customers=customers)
    with pytest.raises(error) as caught:
        _ = await checkout.charge()
    assert not getattr(caught.value, "charge_possible", False)
    assert checkout.api.sent(PAYMENTS) == []


async def test_failures_are_logged_without_personal_data(
    capabilities: PaymentCapabilities, caplog: pytest.LogCaptureFixture
) -> None:
    checkout = _checkout(capabilities, installments=1, payments=errors("invalid_creditCard", f"cpf_{VALID_CPF}"))
    with caplog.at_level(logging.DEBUG), pytest.raises(PaymentDeclinedError):
        _ = await checkout.charge()
    logged = "\n".join(str(vars(record)) for record in caplog.records)
    assert "invalid_creditCard" in logged
    for secret in (VALID_CPF, VALID_CARD, API_KEY, "maria@example.com"):
        assert secret not in logged


@pytest.mark.parametrize("qr_code", [reply(500), reply(200, {}), httpx.ReadTimeout("demorou")])
async def test_a_missing_qr_code_does_not_lose_the_charge(capabilities: PaymentCapabilities, qr_code: Reply) -> None:
    checkout = _checkout(capabilities, qr_code=qr_code)
    charge = await checkout.gateway.create_charge(checkout.order, checkout.command, client_ip=IP)
    assert charge.payment_id == "pay_1"
    assert charge.pix is None


async def test_reconciliation_uses_the_order_reference(capabilities: PaymentCapabilities) -> None:
    found = reply(200, {"data": [{"id": "pay_0", "deleted": True}, {"id": "pay_1", "deleted": False}]})
    checkout = _checkout(capabilities, search=found)
    charge = await checkout.gateway.find_charge(checkout.order)
    assert charge is not None
    assert charge.payment_id == "pay_1"
    assert charge.pix is not None
    (request,) = checkout.api.sent(SEARCH)
    assert request.url.params["externalReference"] == str(checkout.order.id)
    assert checkout.api.sent(PAYMENTS) == []
    assert await _checkout(capabilities).gateway.find_charge(checkout.order) is None


@pytest.mark.parametrize("search", [reply(401), reply(200, {"erro": 1}), httpx.ConnectError("sem rede")])
async def test_reconciliation_failure_is_not_an_empty_answer(capabilities: PaymentCapabilities, search: Reply) -> None:
    checkout = _checkout(capabilities, search=search)
    with pytest.raises(PaymentUnavailableError) as caught:
        _ = await checkout.gateway.find_charge(checkout.order)
    assert caught.value.charge_possible


class Drip(httpx.AsyncByteStream):
    """Resposta que nunca acaba, com um byte por vez: cada pedaço reinicia o limite de leitura do httpx."""

    @override
    async def __aiter__(self) -> AsyncGenerator[bytes]:
        while True:
            yield b" "
            await asyncio.sleep(0.01)


def _dripping(capabilities: PaymentCapabilities, slow_route: str) -> AsaasPaymentGateway:
    def answer(request: httpx.Request) -> httpx.Response:
        if f"{request.method} {request.url.path}" == slow_route:
            return httpx.Response(200, stream=Drip())
        return reply(200, {"id": "cus_1"})

    return AsaasPaymentGateway(
        client=httpx.AsyncClient(transport=httpx.MockTransport(answer)),
        base_url="https://api-sandbox.asaas.com",
        api_key=SecretStr(API_KEY),
        capabilities=capabilities,
    )


async def test_a_dripping_answer_has_a_total_deadline(
    capabilities: PaymentCapabilities, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.infra.payments.asaas._DEFAULT_SECONDS", 0.1)
    monkeypatch.setattr("app.infra.payments.asaas._CARD_SECONDS", 0.1)
    order = OrderFactory.build(method=PaymentMethod.CREDIT_CARD)
    command = PlaceOrderFactory.build(payment=CardPaymentFactory.build())
    async with asyncio.timeout(5):
        with pytest.raises(PaymentUnavailableError) as customer:
            _ = await _dripping(capabilities, CUSTOMERS).create_charge(order, command, client_ip=IP)
        # A cobrança pode existir, então nunca é tratada como "não enviada".
        with pytest.raises(PaymentAmbiguousError):
            _ = await _dripping(capabilities, PAYMENTS).create_charge(order, command, client_ip=IP)
        with pytest.raises(PaymentUnavailableError) as search:
            _ = await _dripping(capabilities, SEARCH).find_charge(order)
    assert not customer.value.charge_possible
    assert search.value.charge_possible


def _webhook(event: str, value: str = "370.10", reference: str = '"nada"') -> bytes:
    return (
        f'{{"id":"evt_1","event":"{event}","dateCreated":"2027-05-01 10:00:00","payment":{{"object":"payment",'
        f'"id":"pay_1","installment":null,"value":{value},"netValue":365.2,"externalReference":{reference}}}}}'
    ).encode()


@pytest.mark.parametrize(
    ("event", "kind"),
    [
        ("PAYMENT_CONFIRMED", PaymentEventKind.PAID),
        ("PAYMENT_RECEIVED", PaymentEventKind.PAID),
        ("PAYMENT_OVERDUE", PaymentEventKind.EXPIRED),
        ("PAYMENT_DELETED", PaymentEventKind.EXPIRED),
        ("PAYMENT_REPROVED_BY_RISK_ANALYSIS", PaymentEventKind.DECLINED),
        ("PAYMENT_CREDIT_CARD_CAPTURE_REFUSED", PaymentEventKind.DECLINED),
        ("PAYMENT_REFUNDED", PaymentEventKind.REFUNDED),
        ("PAYMENT_CHARGEBACK_REQUESTED", PaymentEventKind.REFUNDED),
        ("PAYMENT_CREATED", PaymentEventKind.IGNORED),
        ("EVENTO_DO_FUTURO", PaymentEventKind.IGNORED),
    ],
)
def test_webhook_events(event: str, kind: PaymentEventKind) -> None:
    parsed = parse_webhook(_webhook(event))
    assert parsed.kind is kind
    assert parsed.payment_id == "pay_1"
    assert parsed.order_id is None


@pytest.mark.parametrize("value", ["370.10", "0.07", "1234567.89", "106.67", "320"])
def test_webhook_values_are_exact(value: str) -> None:
    assert parse_webhook(_webhook("PAYMENT_CONFIRMED", value)).value == Decimal(value)


def test_webhook_reference_points_to_the_order() -> None:
    order = OrderFactory.build()
    assert parse_webhook(_webhook("PAYMENT_CONFIRMED", reference=f'"{order.id}"')).order_id == order.id
    assert parse_webhook(_webhook("PAYMENT_CONFIRMED", reference="null")).order_id is None
    assert parse_webhook(b'{"id":"evt_2","event":"TRANSFER_CREATED"}').payment_id is None


@pytest.mark.parametrize(
    "body", [b"", b"[]", b'{"event":"PAYMENT_CONFIRMED"}', _webhook("PAYMENT_CONFIRMED", "NaN"), _webhook("", "1")]
)
def test_unreadable_webhooks_are_refused(body: bytes) -> None:
    with pytest.raises(InvalidInputError):
        _ = parse_webhook(body)
