import logging
from http import HTTPStatus
from typing import TYPE_CHECKING, Final

import httpx

from app.domain.errors import EmailDeliveryError
from app.infra.json_body import encode_json

if TYPE_CHECKING:
    from pydantic import SecretStr

    from app.domain.models import EmailMessage

logger = logging.getLogger(__name__)

_RESEND_URL: Final = "https://api.resend.com/emails"
_USER_AGENT: Final = "pokemart-casamento/1.0"
_TIMEOUT: Final = httpx.Timeout(15.0, connect=5.0)
# 401 e 403 são defeito da conta (chave trocada, domínio por verificar), não da mensagem: ela sai depois do conserto.
_RETRYABLE: Final = frozenset(
    {
        HTTPStatus.UNAUTHORIZED,
        HTTPStatus.FORBIDDEN,
        HTTPStatus.REQUEST_TIMEOUT,
        HTTPStatus.CONFLICT,
        HTTPStatus.TOO_MANY_REQUESTS,
    }
)


class MockEmailService:
    async def send(self, message: EmailMessage) -> None:
        logger.info("email_simulated", extra={"kind": message.kind.value, "email_id": str(message.id)})


class ResendEmailService:
    def __init__(self, *, client: httpx.AsyncClient, api_key: SecretStr, sender: str) -> None:
        self._client: httpx.AsyncClient = client
        self._api_key: SecretStr = api_key
        self._sender: str = sender

    async def send(self, message: EmailMessage) -> None:
        body = {
            "from": self._sender,
            "to": message.to,
            "subject": message.subject,
            "html": message.html,
            "text": message.text,
        }
        headers = {
            "Authorization": f"Bearer {self._api_key.get_secret_value()}",
            "Content-Type": "application/json",
            # O Resend descarta repetições com a mesma chave por cerca de 24 h. Um reenvio mais tardio, se a resposta
            # do primeiro se perdeu, pode duplicar o e-mail: melhor que nunca chegar.
            "Idempotency-Key": str(message.id),
            "User-Agent": _USER_AGENT,
        }
        try:
            response = await self._client.post(
                _RESEND_URL, content=encode_json(body), headers=headers, timeout=_TIMEOUT
            )
        except httpx.RequestError as exc:
            raise EmailDeliveryError(type(exc).__name__, retryable=True) from exc
        if not response.is_success:
            retryable = response.is_server_error or response.status_code in _RETRYABLE
            reason = f"http_{response.status_code}"
            raise EmailDeliveryError(reason, retryable=retryable)
