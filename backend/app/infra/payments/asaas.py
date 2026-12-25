"""Cobrança pela API do Asaas (Pix e cartão).

A regra que manda aqui: só é seguro cobrar de novo quando se sabe que nada foi cobrado. Falha antes de enviar a
cobrança, 4xx e recusa são seguras; tempo esgotado, resposta ilegível e 5xx na criação da cobrança são ambíguos.
"""

import asyncio
import logging
import re
from datetime import UTC, datetime
from http import HTTPStatus
from typing import TYPE_CHECKING, Final

import httpx
from pydantic import BaseModel, SecretStr, TypeAdapter, ValidationError

from app.domain.errors import (
    PayerRejectedError,
    PaymentAmbiguousError,
    PaymentDeclinedError,
    PaymentUnavailableError,
)
from app.domain.models import (
    CardPayment,
    Charge,
    Order,
    OrderId,
    Payer,
    PaymentCapabilities,
    PaymentMethod,
    PixCode,
    PlaceOrder,
)
from app.infra.json_body import encode_json
from app.infra.payments.asaas_schemas import (
    AsaasCustomer,
    AsaasErrorList,
    AsaasPayment,
    AsaasPaymentList,
    AsaasPixQrCode,
)
from app.infra.payments.dates import pix_due_date

if TYPE_CHECKING:
    from collections.abc import Mapping

    from app.infra.config import SplitRule

logger = logging.getLogger(__name__)

type JsonBody = dict[str, object]

_USER_AGENT: Final = "pokemart-casamento/1.0"
_DESCRIPTION: Final = "Presente de casamento - John & Laila"
# Prazos da chamada inteira: os limites do httpx recomeçam a cada pedaço recebido. A soma dos dois (cliente e
# cobrança) precisa ficar abaixo do proxy_read_timeout do nginx.
_DEFAULT_SECONDS: Final = 15.0
# A documentação pede pelo menos 60 s: a autorização do cartão é síncrona.
_CARD_SECONDS: Final = 70.0
_CONNECT_SECONDS: Final = 5.0
_BAD_PAYER: Final = "O banco não aceitou os dados do pagador. Confira nome, CPF e e-mail."

# Nestas falhas a requisição nem chegou a sair.
_NOT_SENT: Final = (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout)
# O TimeoutError é o prazo da chamada inteira: o pedido pode ter chegado, então ele nunca conta como não enviado.
_NO_ANSWER: Final = (httpx.RequestError, TimeoutError)
_PAYER_ERROR: Final = re.compile(r"cpf_?cnpj|email|name", re.IGNORECASE)
_CARD_ERROR: Final = re.compile(
    r"card|ccv|holder|cpf_?cnpj|postal_?code|phone|address_?number|email|not_?authori[sz]ed|refused|denied",
    re.IGNORECASE,
)
_SAFE_CODE: Final = re.compile(r"[A-Za-z_.]{1,64}")

_customers: TypeAdapter[AsaasCustomer] = TypeAdapter(AsaasCustomer)
_payments: TypeAdapter[AsaasPayment] = TypeAdapter(AsaasPayment)
_payment_lists: TypeAdapter[AsaasPaymentList] = TypeAdapter(AsaasPaymentList)
_qr_codes: TypeAdapter[AsaasPixQrCode] = TypeAdapter(AsaasPixQrCode)
_errors: TypeAdapter[AsaasErrorList] = TypeAdapter(AsaasErrorList)


class AsaasPaymentGateway:
    def __init__(
        self,
        *,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: SecretStr,
        capabilities: PaymentCapabilities,
        split: tuple[SplitRule, ...] = (),
    ) -> None:
        self._client: httpx.AsyncClient = client
        self._base_url: str = base_url
        self._api_key: SecretStr = api_key
        self._capabilities: PaymentCapabilities = capabilities
        self._split: tuple[SplitRule, ...] = split

    @property
    def capabilities(self) -> PaymentCapabilities:
        return self._capabilities

    async def create_charge(self, order: Order, command: PlaceOrder, *, client_ip: str) -> Charge:
        customer_id = await self._create_customer(order.id, command.payer)
        payment = await self._create_payment(order, command, customer_id, client_ip)
        return await self._to_charge(order, payment)

    async def find_charge(self, order: Order) -> Charge | None:
        response = await self._read("/v3/payments", {"externalReference": str(order.id)})
        payments = _parse(_payment_lists, response)
        if payments is None:
            _log_failure("find", "unreadable_response")
            raise PaymentUnavailableError(charge_possible=True)
        payment = next((payment for payment in payments.data if not payment.deleted), None)
        return None if payment is None else await self._to_charge(order, payment)

    async def _create_customer(self, order_id: OrderId, payer: Payer) -> str:
        body: JsonBody = {
            "name": payer.full_name,
            "cpfCnpj": payer.cpf.get_secret_value(),
            "email": payer.email,
            "externalReference": str(order_id),
            "notificationDisabled": True,
        }
        try:
            response = await self._post("/v3/customers", body, _DEFAULT_SECONDS)
        except _NO_ANSWER as exc:
            _log_failure("customers", type(exc).__name__)
            raise PaymentUnavailableError from exc
        customer = _parse(_customers, response) if response.is_success else None
        if customer is not None:
            return customer.id
        codes = _error_codes(response)
        _log_failure("customers", f"{response.status_code} {codes}")
        if response.status_code == HTTPStatus.BAD_REQUEST and _PAYER_ERROR.search(codes):
            raise PayerRejectedError(_BAD_PAYER)
        raise PaymentUnavailableError

    async def _create_payment(
        self, order: Order, command: PlaceOrder, customer_id: str, client_ip: str
    ) -> AsaasPayment:
        body = self._payment_body(order, customer_id)
        seconds = _DEFAULT_SECONDS
        if isinstance(command.payment, CardPayment):
            body |= _card_body(command, command.payment, client_ip)
            seconds = _CARD_SECONDS
        try:
            response = await self._post("/v3/payments", body, seconds)
        except _NOT_SENT as exc:
            _log_failure("payments", type(exc).__name__)
            raise PaymentUnavailableError from exc
        except _NO_ANSWER as exc:
            _log_failure("payments", type(exc).__name__)
            raise PaymentAmbiguousError from exc
        if not response.is_success:
            raise _payment_error(response, order.method)
        payment = _parse(_payments, response)
        if payment is None:
            _log_failure("payments", "unreadable_response")
            raise PaymentAmbiguousError
        return payment

    def _payment_body(self, order: Order, customer_id: str) -> JsonBody:
        body: JsonBody = {
            "customer": customer_id,
            "billingType": "PIX" if order.method is PaymentMethod.PIX else "CREDIT_CARD",
            # No cartão a cobrança é imediata seja qual for a data; amanhã evita recusa por data passada à meia-noite.
            "dueDate": pix_due_date(datetime.now(UTC)).isoformat(),
            "externalReference": str(order.id),
            "description": _DESCRIPTION,
        }
        if order.installments > 1:
            body |= {"installmentCount": order.installments, "totalValue": order.total}
        else:
            body["value"] = order.total
        if self._split:
            body["split"] = [_split_body(rule, order.installments) for rule in self._split]
        return body

    async def _to_charge(self, order: Order, payment: AsaasPayment) -> Charge:
        pix = await self._fetch_pix(payment.id) if order.method is PaymentMethod.PIX else None
        return Charge(payment_id=payment.id, installment_id=payment.installment, pix=pix)

    async def _fetch_pix(self, payment_id: str) -> PixCode | None:
        """Sem QR Code a cobrança continua valendo: o pedido segue pendente e o código é buscado de novo depois."""
        try:
            response = await self._read(f"/v3/payments/{payment_id}/pixQrCode", None)
        except PaymentUnavailableError:
            return None
        qr_code = _parse(_qr_codes, response)
        if qr_code is None:
            _log_failure("pix_qr_code", "unreadable_response")
            return None
        return PixCode(
            qr_code_base64=qr_code.encoded_image, copy_paste=qr_code.payload, expires_at=qr_code.expiration_date
        )

    async def _read(self, path: str, params: Mapping[str, str] | None) -> httpx.Response:
        try:
            async with asyncio.timeout(_DEFAULT_SECONDS):
                response = await self._client.get(
                    self._base_url + path, params=params, headers=self._headers(), timeout=_limits(_DEFAULT_SECONDS)
                )
        except _NO_ANSWER as exc:
            _log_failure("read", type(exc).__name__)
            raise PaymentUnavailableError(charge_possible=True) from exc
        if not response.is_success:
            _log_failure("read", f"{response.status_code} {_error_codes(response)}")
            raise PaymentUnavailableError(charge_possible=True)
        return response

    async def _post(self, path: str, body: JsonBody, seconds: float) -> httpx.Response:
        headers = self._headers() | {"Content-Type": "application/json"}
        async with asyncio.timeout(seconds):
            return await self._client.post(
                self._base_url + path, content=encode_json(body), headers=headers, timeout=_limits(seconds)
            )

    def _headers(self) -> dict[str, str]:
        return {
            "access_token": self._api_key.get_secret_value(),
            "User-Agent": _USER_AGENT,
            "Accept": "application/json",
        }


def _limits(seconds: float) -> httpx.Timeout:
    return httpx.Timeout(seconds, connect=_CONNECT_SECONDS)


def _split_body(rule: SplitRule, installments: int) -> JsonBody:
    if rule.fixed_value is not None:
        # No parcelado o Asaas repassa o fixedValue em cada parcela; o totalFixedValue ele divide entre elas.
        return {
            "walletId": rule.wallet_id,
            "totalFixedValue" if installments > 1 else "fixedValue": rule.fixed_value,
        }
    return {"walletId": rule.wallet_id, "percentualValue": rule.percentual_value}


def _card_body(command: PlaceOrder, payment: CardPayment, client_ip: str) -> JsonBody:
    card, billing = payment.card, payment.billing
    return {
        "creditCard": {
            "holderName": card.holder_name,
            "number": card.number.get_secret_value(),
            "expiryMonth": card.expiry_month,
            "expiryYear": card.expiry_year,
            "ccv": card.cvv.get_secret_value(),
        },
        "creditCardHolderInfo": {
            "name": command.payer.full_name,
            "email": command.payer.email,
            "cpfCnpj": command.payer.cpf.get_secret_value(),
            "postalCode": billing.postal_code,
            "addressNumber": billing.address_number,
            "phone": billing.phone,
        },
        "remoteIp": client_ip,
    }


def _payment_error(response: httpx.Response, method: PaymentMethod) -> PaymentDeclinedError | PaymentUnavailableError:
    codes = _error_codes(response)
    _log_failure("payments", f"{response.status_code} {codes}")
    is_card_problem = method is PaymentMethod.CREDIT_CARD and _CARD_ERROR.search(codes)
    if response.status_code == HTTPStatus.BAD_REQUEST and is_card_problem:
        return PaymentDeclinedError()
    # 4xx quer dizer que nada foi criado, menos o 408; em 5xx e afins a cobrança pode existir.
    is_refused = response.is_client_error and response.status_code != HTTPStatus.REQUEST_TIMEOUT
    return PaymentUnavailableError(charge_possible=not is_refused)


def _error_codes(response: httpx.Response) -> str:
    """Só os códigos: a descrição pode repetir dados do pagador."""
    parsed = _parse(_errors, response)
    codes = [error.code for error in parsed.errors if _SAFE_CODE.fullmatch(error.code)] if parsed else []
    return ",".join(codes) or "unknown"


def _parse[M: BaseModel](adapter: TypeAdapter[M], response: httpx.Response) -> M | None:
    try:
        return adapter.validate_json(response.content)
    except ValidationError:
        return None


def _log_failure(operation: str, reason: str) -> None:
    logger.error("asaas_request_failed", extra={"operation": operation, "reason": reason})
