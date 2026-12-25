"""O backend montado como em produção. Só a rede é simulada: Asaas, Resend e Cloudflare respondem por aqui."""

import asyncio
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Final
from uuid import uuid4

import httpx
import respx
from pydantic import SecretStr

from app.api.application import create_app
from app.composition import build_services
from app.infra.config import Settings
from tests.access_tokens import AUDIENCE, EMAIL, KEY, TEAM, certs, public_jwk
from tests.factories import pix_payload
from tests.fake_http import Reply, reply

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator
    from pathlib import Path

ASAAS_KEY: Final = "chave-de-producao-do-asaas"
RESEND_KEY: Final = "chave-de-producao-do-resend"
WEBHOOK_TOKEN: Final = "token-de-producao-do-webhook-com-folga"
IDEMPOTENCY_SECRET: Final = "segredo-de-producao-da-idempotencia"
PROXY: Final = "10.0.0.2"
QR_CODE: Final = {"encodedImage": "iVBORw0KGgo=", "payload": "00020126", "expirationDate": "2027-05-02 23:59:59"}

_ASAAS: Final = "https://api.asaas.com/v3"
_ROUTES: Final = {
    f"GET {TEAM}/cdn-cgi/access/certs": "certs",
    f"POST {_ASAAS}/customers": "customers",
    f"POST {_ASAAS}/payments": "payments",
    f"GET {_ASAAS}/payments": "search",
    f"GET {_ASAAS}/payments/pay_1/pixQrCode": "qr_code",
    "POST https://api.resend.com/emails": "emails",
}


def production_settings(tmp_path: Path, **changes: object) -> Settings:
    values: dict[str, object] = {
        "environment": "production",
        "database_path": tmp_path / "pokemart.db",
        "payment_provider": "asaas",
        "asaas_api_key": SecretStr(ASAAS_KEY),
        "asaas_base_url": "https://api.asaas.com",
        "asaas_webhook_token": SecretStr(WEBHOOK_TOKEN),
        "email_provider": "resend",
        "resend_api_key": SecretStr(RESEND_KEY),
        "email_from": "Lojinha <lojinha@loja.test>",
        "couple_emails": "john@example.com,laila@example.com",
        "admin_auth_mode": "cloudflare",
        "admin_emails": EMAIL,
        "cf_access_team_domain": TEAM,
        "cf_access_aud": AUDIENCE,
        "idempotency_secret": SecretStr(IDEMPOTENCY_SECRET),
        "cookie_secure": True,
        "trusted_proxies": "10.0.0.0/8",
        # Os testes de limite baixam estes valores; os outros disparam muitas requisições do mesmo IP.
        "rate_limit_orders": 1000,
        "rate_limit_requests": 10_000,
    }
    return Settings.model_validate(values | changes)


def _default_answers() -> dict[str, Reply]:
    return {
        "certs": certs(public_jwk(KEY, "k1")),
        "customers": reply(200, {"id": "cus_1"}),
        "payments": reply(200, {"id": "pay_1"}),
        "search": reply(200, {"data": []}),
        "qr_code": reply(200, QR_CODE),
        "emails": reply(200, {"id": "email_1"}),
    }


@dataclass
class Network:
    """Tudo o que o backend manda para fora. `answers` pode mudar no meio do teste."""

    answers: dict[str, Reply] = field(default_factory=_default_answers)
    requests: list[httpx.Request] = field(default_factory=list)
    emails: asyncio.Queue[httpx.Request] = field(default_factory=asyncio.Queue)

    def sent(self, name: str) -> list[httpx.Request]:
        return [request for request in self.requests if _ROUTES.get(_route(request)) == name]

    async def answer(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        name = _ROUTES[_route(request)]
        if name == "emails":
            await self.emails.put(request)
        answer = self.answers[name]
        if isinstance(answer, Exception):
            raise answer
        return httpx.Response(answer.status_code, headers=answer.headers, content=answer.content)


def _route(request: httpx.Request) -> str:
    return f"{request.method} {request.url.copy_with(query=None)}"


@dataclass(frozen=True)
class Production:
    client: httpx.AsyncClient
    network: Network

    async def order(self, *, key: str | None = None, **changes: object) -> httpx.Response:
        headers = {"Idempotency-Key": key or str(uuid4())}
        return await self.client.post("/api/orders", json=pix_payload(**changes), headers=headers)

    async def webhook(self, event: str, order_id: object, *, value: str = "321.00") -> httpx.Response:
        body = (
            f'{{"id":"evt_{uuid4()}","event":"{event}",'
            f'"payment":{{"id":"pay_1","value":{value},"externalReference":"{order_id}"}}}}'
        )
        return await self.client.post(
            "/api/webhooks/asaas", content=body, headers={"asaas-access-token": WEBHOOK_TOKEN}
        )

    async def next_email(self) -> httpx.Request:
        async with asyncio.timeout(5):
            return await self.network.emails.get()

    def charges(self) -> int:
        """Quantas vezes o Asaas foi mandado cobrar."""
        return len(self.network.sent("payments"))


@asynccontextmanager
async def running_production(tmp_path: Path, *, peer: str = PROXY, **changes: object) -> AsyncGenerator[Production]:
    """Uma chamada a qualquer endereço fora de `_ROUTES` faz o teste falhar."""
    network = Network()
    with respx.MockRouter(assert_all_called=False) as router:
        _ = router.route().mock(side_effect=network.answer)
        app = create_app(build_services(production_settings(tmp_path, **changes)))
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False, client=(peer, 1234))
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=transport, base_url="https://testserver") as client,
        ):
            yield Production(client, network)
    assert {_route(request) for request in network.requests} <= set(_ROUTES)
