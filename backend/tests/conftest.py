import os
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Final, override

import httpx
import pytest
from hypothesis import HealthCheck, settings
from pydantic import SecretStr

from app.api.application import create_app
from app.api.order_events import OrderStreams
from app.api.services import ApiOptions, RateLimits, Services
from app.application.admin import AdminService
from app.application.checkout import CheckoutService, OrderLimits
from app.application.keyed_lock import KeyedLock
from app.application.mural import MuralService
from app.application.orders import OrderQueries
from app.application.payment_events import PaymentEventService
from app.application.pix_recovery import PixRecovery
from app.domain.errors import UnauthorizedError
from app.domain.models import Catalog, OrderId, PaymentCapabilities, PaymentEvent, PaymentMethod
from app.infra.catalog import load_catalog
from app.infra.config import Settings
from app.infra.db.admin import SqliteAdminRepository
from app.infra.db.database import Database
from app.infra.db.mural import SqliteMuralRepository
from app.infra.db.orders import SqliteOrderRepository
from app.infra.db.outbox import SqliteEmailOutbox
from app.infra.notifier import InProcessNotifier
from app.infra.payments.mock import MockPaymentGateway
from app.infra.security.rate_limit import ClientLimiter, SlidingWindowCardBrake, StreamSlots
from tests.factories import pix_payload

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator
    from pathlib import Path

    from fastapi import FastAPI
    from starlette.datastructures import Headers

ADMIN_ASSERTION: Final = "assinatura-de-teste"
ADMIN_EMAIL: Final = "noivos@example.com"
WEBHOOK_TOKEN: Final = "token-de-teste-com-mais-de-32-caracteres"

# "ci" é determinístico; "dev" procura casos novos a cada execução. HYPOTHESIS_PROFILE escolhe à mão.
settings.register_profile(
    "ci", max_examples=100, deadline=None, derandomize=True, suppress_health_check=[HealthCheck.too_slow]
)
settings.register_profile("dev", max_examples=100, deadline=None, suppress_health_check=[HealthCheck.too_slow])
settings.load_profile(os.environ.get("HYPOTHESIS_PROFILE", "ci" if os.environ.get("CI") else "dev"))


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@dataclass
class SignalRecorder(InProcessNotifier):
    """O notificador de verdade, que também anota as chamadas e faz as vezes do worker de e-mail."""

    notified: list[OrderId] = field(default_factory=list)
    wakes: int = 0

    def __post_init__(self) -> None:
        super().__init__()

    @override
    def notify(self, order_id: OrderId) -> None:
        self.notified.append(order_id)
        super().notify(order_id)

    def wake(self) -> None:
        self.wakes += 1


@dataclass(frozen=True)
class World:
    """O backend montado com SQLite de verdade, gateway mock e autenticação de teste."""

    app: FastAPI
    database: Database
    orders: SqliteOrderRepository
    outbox: SqliteEmailOutbox
    gateway: MockPaymentGateway
    checkout: CheckoutService
    payment_events: PaymentEventService
    pix_recovery: PixRecovery
    signals: SignalRecorder
    streams: OrderStreams
    rate_limits: RateLimits
    order_locks: KeyedLock[OrderId]
    admin: AdminService


@pytest.fixture(scope="session")
def catalog() -> Catalog:
    return load_catalog(Settings().catalog_path)


@pytest.fixture(scope="session")
def capabilities() -> PaymentCapabilities:
    return default_capabilities()


def default_capabilities() -> PaymentCapabilities:
    config = Settings()
    return PaymentCapabilities(
        methods=(PaymentMethod.PIX, PaymentMethod.CREDIT_CARD),
        min_charge=config.payment_min_charge,
        min_installment=config.payment_min_installment,
        max_installments=config.payment_max_installments,
        max_installments_other_brands=12,
        sandbox=True,
    )


@pytest.fixture
async def database(tmp_path: Path) -> AsyncGenerator[Database]:
    opened = Database(tmp_path / "pokemart.db")
    await opened.open()
    yield opened
    await opened.close()


@pytest.fixture
def world(database: Database, catalog: Catalog, capabilities: PaymentCapabilities) -> World:
    return build_world(database, catalog, MockPaymentGateway(capabilities))


def build_world(
    database: Database,
    catalog: Catalog,
    gateway: MockPaymentGateway,
    *,
    docs_enabled: bool = False,
    card_brake: SlidingWindowCardBrake | None = None,
) -> World:
    """Montar o OpenAPI custa dez vezes mais que o resto, então só o monta quem o testa."""
    config = Settings()
    signals = SignalRecorder()
    orders = SqliteOrderRepository(database)
    limits = OrderLimits(
        message_max_length=config.message_max_length,
        nickname_max_length=config.nickname_max_length,
        max_lines=config.max_lines,
        max_order_total=config.max_order_total,
    )
    checkout = CheckoutService(
        catalog=catalog,
        limits=limits,
        orders=orders,
        gateway=gateway,
        fingerprint_key=SecretStr("chave-de-teste"),
        card_brake=card_brake or SlidingWindowCardBrake(limit=1_000, window_seconds=60),
    )
    payment_events = PaymentEventService(orders=orders, notifier=signals, email_worker=signals)
    pix_recovery = PixRecovery(checkout)
    queries = OrderQueries(orders)
    order_locks: KeyedLock[OrderId] = KeyedLock()
    streams = OrderStreams(
        queries=queries, notifier=signals, slots=StreamSlots(total=4, per_client=2), max_seconds=30, ping_seconds=15
    )
    # Folgados: as rajadas dos testes saem do mesmo IP. Os limites têm testes próprios.
    rate_limits = RateLimits(
        requests=ClientLimiter(limit=10_000, window_seconds=60),
        orders=ClientLimiter(limit=1_000, window_seconds=60),
    )
    admin = AdminService(SqliteAdminRepository(database), order_locks=order_locks)
    services = Services(
        options=ApiOptions(
            cookie_secure=False,
            docs_enabled=docs_enabled,
            dev_routes_enabled=True,
            max_body_bytes=config.max_body_bytes,
            webhook_token=SecretStr(WEBHOOK_TOKEN),
        ),
        catalog=catalog,
        limits=limits,
        capabilities=gateway.capabilities,
        checkout=checkout,
        order_queries=queries,
        order_streams=streams,
        payment_events=payment_events,
        pix_recovery=pix_recovery,
        mural=MuralService(SqliteMuralRepository(database)),
        admin=admin,
        authenticate_admin=_authenticate,
        parse_webhook=PaymentEvent.model_validate_json,
        resolve_client_ip=_peer_ip,
        rate_limits=rate_limits,
        is_ready=database.is_ready,
        lifespan=_no_lifespan,
    )
    return World(
        app=create_app(services),
        database=database,
        orders=orders,
        outbox=SqliteEmailOutbox(database),
        gateway=gateway,
        checkout=checkout,
        payment_events=payment_events,
        pix_recovery=pix_recovery,
        signals=signals,
        streams=streams,
        rate_limits=rate_limits,
        order_locks=order_locks,
        admin=admin,
    )


@pytest.fixture
async def client(world: World) -> AsyncGenerator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=world.app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as opened:
        yield opened


async def _authenticate(assertion: str | None) -> str:
    if assertion != ADMIN_ASSERTION:
        raise UnauthorizedError
    return ADMIN_EMAIL


def _peer_ip(peer: str | None, _headers: Headers) -> str:
    return peer or ""


@asynccontextmanager
async def _no_lifespan() -> AsyncGenerator[None]:
    yield


async def post_order(client: httpx.AsyncClient, key: str, **changes: object) -> httpx.Response:
    return await client.post("/api/orders", json=pix_payload(**changes), headers={"Idempotency-Key": key})
