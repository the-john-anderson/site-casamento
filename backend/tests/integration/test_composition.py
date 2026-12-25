"""O backend montado como em produção, a partir da configuração."""

import asyncio
import re
import runpy
import signal
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING
from uuid import uuid4

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from pydantic import SecretStr

from app import composition
from app.api.application import create_app
from app.domain.models import EmailKind, EmailMessage, OrderId
from app.infra.config import Settings
from app.infra.email.services import MockEmailService
from tests.conftest import post_order
from tests.factories import pix_payload
from tests.log_state import restored_logging

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator, Generator
    from pathlib import Path

pytestmark = pytest.mark.anyio

WEBHOOK_TOKEN = "token-de-teste-com-mais-de-32-caracteres"
SECRET = "x" * 40


@pytest.fixture(autouse=True)
def keep_logging() -> Generator[None]:
    """Importar o app.main configura o logging do processo inteiro."""
    with restored_logging():
        yield


def _settings(tmp_path: Path, **changes: object) -> Settings:
    values: dict[str, object] = {
        "database_path": tmp_path / "pokemart.db",
        "asaas_webhook_token": SecretStr(WEBHOOK_TOKEN),
        "couple_emails": "john@example.com",
    }
    return Settings.model_validate(values | changes)


@asynccontextmanager
async def _running(settings: Settings) -> AsyncGenerator[httpx.AsyncClient]:
    app: FastAPI = create_app(composition.build_services(settings))
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False, client=("10.0.0.2", 1234))
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=transport, base_url="http://testserver") as client,
    ):
        yield client


def _order_id(response: httpx.Response) -> str:
    match = re.search(r'"id":"([0-9a-f-]{36})"', response.text)
    assert match, response.text
    return match[1]


async def test_a_pix_order_is_paid_by_the_real_webhook_format(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    outbox: asyncio.Queue[EmailKind] = asyncio.Queue()

    async def send(_self: MockEmailService, message: EmailMessage) -> None:
        await outbox.put(message.kind)

    monkeypatch.setattr(MockEmailService, "send", send)
    async with _running(_settings(tmp_path)) as client:
        order_id = _order_id(await post_order(client, str(uuid4())))
        body = {
            "id": "evt_1",
            "event": "PAYMENT_RECEIVED",
            "payment": {"id": "pay_1", "value": 321.0, "externalReference": order_id},
        }
        headers = {"asaas-access-token": WEBHOOK_TOKEN}
        answer = await client.post("/api/webhooks/asaas", json=body, headers=headers)
        assert answer.json() == {"received": True}
        events = await client.get(f"/api/orders/{order_id}/events")
        assert events.text == 'event: status\ndata: {"status":"paid"}\n\n'
        async with asyncio.timeout(5):
            assert {await outbox.get(), await outbox.get()} == set(EmailKind)
        assert (await client.get("/api/admin/summary")).json()["paid_total"] == "321.00"
        unreadable = await client.post("/api/webhooks/asaas", content=b"{}", headers=headers)
        assert unreadable.status_code == 422


async def test_orders_have_a_strict_limit_per_ip(tmp_path: Path) -> None:
    settings = _settings(tmp_path, trusted_proxies="10.0.0.0/8", rate_limit_orders=2, rate_limit_requests=6)
    async with _running(settings) as client:
        guest, other = {"X-Forwarded-For": "198.51.100.1"}, {"CF-Connecting-IP": "198.51.100.2"}
        codes = [(await client.post("/api/orders", json=pix_payload(), headers=guest)).status_code for _ in range(3)]
        # Tentativas inválidas também contam: é assim que se testa cartão roubado.
        assert codes == [400, 400, 429]
        blocked = await post_order(client, str(uuid4()))
        assert blocked.status_code == 201
        assert (await client.post("/api/orders", json=pix_payload(), headers=other)).status_code == 400
        assert [(await client.get("/api/catalog", headers=guest)).status_code for _ in range(4)] == [200] * 3 + [429]
        refused = await client.get("/api/catalog", headers=guest)
        assert int(refused.headers["retry-after"]) >= 1
        assert refused.headers["content-type"] == "application/problem+json"
        assert refused.headers["x-request-id"]
        assert refused.headers["x-content-type-options"] == "nosniff"
        for _ in range(8):
            assert (await client.get("/api/health", headers=guest)).status_code == 200
            # O /api/ready consulta o banco: aberto e sem limite, ocuparia a leitura de todo mundo.
            assert (await client.get("/api/ready", headers=guest)).status_code == 429
            assert (await client.post("/api/webhooks/asaas", headers=guest)).status_code == 401


@pytest.mark.parametrize(("configured", "other_brands"), [(21, 12), (12, 12), (6, 6)])
async def test_other_brands_never_get_more_installments(tmp_path: Path, configured: int, other_brands: int) -> None:
    capabilities = composition.build_services(_settings(tmp_path, payment_max_installments=configured)).capabilities
    assert capabilities.max_installments == configured
    assert capabilities.max_installments_other_brands == other_brands


def _production(tmp_path: Path) -> Settings:
    return _settings(
        tmp_path,
        environment="production",
        payment_provider="asaas",
        asaas_api_key=SecretStr(SECRET),
        asaas_base_url="https://api.asaas.com",
        email_provider="resend",
        resend_api_key=SecretStr(SECRET),
        email_from="Lojinha <lojinha@loja.test>",
        admin_auth_mode="cloudflare",
        cf_access_team_domain="https://noivos.cloudflareaccess.com",
        cf_access_aud=SECRET,
        admin_emails="john@example.com",
        idempotency_secret=SecretStr(SECRET),
        cookie_secure=True,
        trusted_proxies="10.0.0.0/8",
    )


async def test_production_has_no_development_shortcuts(tmp_path: Path) -> None:
    async with _running(_production(tmp_path)) as client:
        assert '"sandbox":false' in (await client.get("/api/catalog")).text
        for path in ("/api/docs", "/api/openapi.json"):
            assert (await client.get(path)).status_code == 404
        assert (await client.post(f"/api/dev/orders/{uuid4()}/confirm")).status_code == 404
        assert (await client.get("/api/admin/summary")).status_code == 401


async def test_background_work_restarts_after_a_crash(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    calls = 0
    recovered = asyncio.Event()

    async def flaky(_self: object) -> None:
        nonlocal calls
        calls += 1
        if calls == 1:
            message = "defeito"
            raise RuntimeError(message)
        recovered.set()
        await asyncio.sleep(30)

    monkeypatch.setattr("app.application.order_sweeper.OrderSweeper.run", flaky)
    monkeypatch.setattr(composition, "_RESTART_PAUSE_SECONDS", 0)
    async with _running(_settings(tmp_path)):
        async with asyncio.timeout(5):
            _ = await recovered.wait()
    assert "background_task_crashed" in caplog.text


async def test_stop_signal_reaches_the_app_and_the_server(tmp_path: Path) -> None:
    received: list[int] = []
    previous = signal.signal(signal.SIGTERM, lambda number, _frame: received.append(number))
    try:
        services = composition.build_services(_settings(tmp_path))
        async with services.lifespan():
            with services.order_streams.notifier.subscribe(OrderId(uuid4())) as stopped:
                signal.raise_signal(signal.SIGTERM)
                async with asyncio.timeout(5):
                    _ = await stopped.wait()
        assert received == [signal.SIGTERM]
        signal.raise_signal(signal.SIGTERM)
        assert len(received) == 2
    finally:
        _ = signal.signal(signal.SIGTERM, previous)


async def test_module_entry_point(monkeypatch: pytest.MonkeyPatch) -> None:
    started: dict[str, object] = {}

    def run(app: str, **options: object) -> None:
        started.update(options, app=app)

    monkeypatch.setattr(uvicorn, "run", run)
    monkeypatch.setenv("POKEMART_PORT", "8123")
    _ = runpy.run_module("app", run_name="__main__")
    assert started["app"] == "app.main:app"
    assert started["port"] == 8123
    assert started["workers"] == 1
    assert started["proxy_headers"] is False


async def test_asgi_entry_point_starts_with_no_configuration() -> None:
    module = runpy.run_module("app.main")
    assert isinstance(module["app"], FastAPI)
