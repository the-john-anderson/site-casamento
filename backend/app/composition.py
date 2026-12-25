"""Monta o backend a partir da configuração. É o único lugar que escolhe entre serviços reais e simulados."""

import asyncio
import logging
import signal
import threading
from contextlib import asynccontextmanager, contextmanager
from typing import TYPE_CHECKING, Final, cast

import httpx
from pydantic import SecretStr

from app.api.order_events import OrderStreams
from app.api.services import AdminAuthenticate, ApiOptions, ClientIpResolver, RateLimits, Services
from app.application.admin import AdminService
from app.application.checkout import CheckoutService, OrderLimits
from app.application.email_worker import EmailOutboxWorker
from app.application.keyed_lock import KeyedLock
from app.application.mural import MuralService
from app.application.order_sweeper import OrderSweeper
from app.application.orders import OrderQueries
from app.application.payment_events import PaymentEventService
from app.application.pix_recovery import PixRecovery
from app.domain.models import MAX_INSTALLMENTS_OTHER_BRANDS, OrderId, PaymentCapabilities, PaymentMethod
from app.infra.catalog import load_catalog
from app.infra.db.admin import SqliteAdminRepository
from app.infra.db.database import Database
from app.infra.db.mural import SqliteMuralRepository
from app.infra.db.orders import SqliteOrderRepository
from app.infra.db.outbox import SqliteEmailOutbox
from app.infra.email.composer import ThemedEmailComposer
from app.infra.email.services import MockEmailService, ResendEmailService
from app.infra.notifier import InProcessNotifier
from app.infra.payments.asaas import AsaasPaymentGateway
from app.infra.payments.asaas_webhook import parse_webhook
from app.infra.payments.mock import MockPaymentGateway
from app.infra.security.admin_auth import CloudflareAccessAuthenticator, authenticate_dev_admin
from app.infra.security.client_ip import resolve_client_ip
from app.infra.security.rate_limit import ClientLimiter, SlidingWindowCardBrake, StreamSlots

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator, Awaitable, Callable, Generator, Mapping
    from types import FrameType

    from starlette.datastructures import Headers

    from app.domain.ports import EmailService, PaymentGateway
    from app.infra.config import Settings

logger = logging.getLogger(__name__)

_RESTART_PAUSE_SECONDS: Final = 5.0
_STOP_SIGNALS: Final = (signal.SIGTERM, signal.SIGINT)


def build_services(settings: Settings) -> Services:
    database = Database(settings.database_path)
    client = httpx.AsyncClient()
    catalog = load_catalog(settings.catalog_path)
    orders = SqliteOrderRepository(database)
    notifier = InProcessNotifier()
    gateway = _build_gateway(settings, client)
    limits = OrderLimits(
        message_max_length=settings.message_max_length,
        nickname_max_length=settings.nickname_max_length,
        max_lines=settings.max_lines,
        max_order_total=settings.max_order_total,
    )
    checkout = CheckoutService(
        catalog=catalog,
        limits=limits,
        orders=orders,
        gateway=gateway,
        fingerprint_key=settings.idempotency_secret,
        card_brake=SlidingWindowCardBrake(
            limit=settings.rate_limit_card_declines,
            window_seconds=settings.rate_limit_card_declines_window_seconds,
            # A mesma folga que um endereço já tem para fechar pedidos.
            client_limit=settings.rate_limit_orders,
        ),
    )
    # Uma só para a fila de e-mails e a anonimização: é ela que impede um e-mail com dados já apagados.
    order_locks: KeyedLock[OrderId] = KeyedLock()
    email_worker = EmailOutboxWorker(
        outbox=SqliteEmailOutbox(database),
        orders=orders,
        composer=ThemedEmailComposer(
            couple_emails=settings.couple_emails, site_url=settings.site_url, contact_email=settings.contact_email
        ),
        service=_build_email_service(settings, client),
        order_locks=order_locks,
    )
    sweeper = OrderSweeper(checkout=checkout, notifier=notifier)
    pix_recovery = PixRecovery(checkout)
    queries = OrderQueries(orders)

    @asynccontextmanager
    async def lifespan() -> AsyncGenerator[None]:
        async with client:
            await database.open()
            try:
                workers = {
                    "email_worker": email_worker.run,
                    "order_sweeper": sweeper.run,
                    "pix_recovery": pix_recovery.run,
                }
                async with _background(workers):
                    with _on_stop_signal(notifier.close):
                        yield
                    notifier.close()
            finally:
                await database.close()

    return Services(
        options=ApiOptions(
            cookie_secure=settings.cookie_secure,
            docs_enabled=not settings.is_production,
            dev_routes_enabled=settings.payment_provider == "mock",
            max_body_bytes=settings.max_body_bytes,
            webhook_token=settings.asaas_webhook_token,
        ),
        catalog=catalog,
        limits=limits,
        capabilities=gateway.capabilities,
        checkout=checkout,
        order_queries=queries,
        order_streams=OrderStreams(
            queries=queries,
            notifier=notifier,
            slots=StreamSlots(total=settings.sse_max_streams, per_client=settings.sse_max_streams_per_ip),
            max_seconds=settings.sse_max_seconds,
            ping_seconds=settings.sse_ping_seconds,
        ),
        payment_events=PaymentEventService(orders=orders, notifier=notifier, email_worker=email_worker),
        pix_recovery=pix_recovery,
        mural=MuralService(SqliteMuralRepository(database)),
        admin=AdminService(SqliteAdminRepository(database), order_locks=order_locks),
        authenticate_admin=_build_admin_auth(settings, client),
        parse_webhook=parse_webhook,
        resolve_client_ip=_build_ip_resolver(settings),
        rate_limits=RateLimits(
            requests=ClientLimiter(
                limit=settings.rate_limit_requests, window_seconds=settings.rate_limit_requests_window_seconds
            ),
            orders=ClientLimiter(
                limit=settings.rate_limit_orders, window_seconds=settings.rate_limit_orders_window_seconds
            ),
        ),
        is_ready=database.is_ready,
        lifespan=lifespan,
    )


def _build_gateway(settings: Settings, client: httpx.AsyncClient) -> PaymentGateway:
    is_mock = settings.payment_provider == "mock"
    capabilities = PaymentCapabilities(
        methods=(PaymentMethod.PIX, PaymentMethod.CREDIT_CARD),
        min_charge=settings.payment_min_charge,
        min_installment=settings.payment_min_installment,
        max_installments=settings.payment_max_installments,
        max_installments_other_brands=min(settings.payment_max_installments, MAX_INSTALLMENTS_OTHER_BRANDS),
        # Liga o botão "simular pagamento", que depende da rota de desenvolvimento e só existe com o mock.
        sandbox=is_mock,
    )
    if is_mock:
        return MockPaymentGateway(capabilities)
    return AsaasPaymentGateway(
        client=client,
        base_url=settings.asaas_base_url,
        api_key=settings.asaas_api_key or SecretStr(""),
        capabilities=capabilities,
        split=settings.asaas_split,
    )


def _build_email_service(settings: Settings, client: httpx.AsyncClient) -> EmailService:
    if settings.email_provider == "mock":
        return MockEmailService()
    return ResendEmailService(
        client=client, api_key=settings.resend_api_key or SecretStr(""), sender=settings.email_from
    )


def _build_admin_auth(settings: Settings, client: httpx.AsyncClient) -> AdminAuthenticate:
    if settings.admin_auth_mode == "dev":
        return authenticate_dev_admin
    return CloudflareAccessAuthenticator(
        client=client,
        team_domain=settings.cf_access_team_domain or "",
        audience=settings.cf_access_aud or "",
        allowed_emails=settings.admin_emails,
    ).authenticate


def _build_ip_resolver(settings: Settings) -> ClientIpResolver:
    def resolve(peer: str | None, headers: Headers) -> str:
        return resolve_client_ip(
            peer,
            cf_connecting_ip=headers.get("cf-connecting-ip"),
            # Um cabeçalho repetido vale como lista: juntar mantém o valor do proxy mais próximo no fim.
            forwarded_for=",".join(headers.getlist("x-forwarded-for")),
            trusted=settings.trusted_proxies,
        )

    return resolve


@asynccontextmanager
async def _background(workers: Mapping[str, Callable[[], Awaitable[None]]]) -> AsyncGenerator[None]:
    tasks = [asyncio.create_task(_keep_running(name, work), name=name) for name, work in workers.items()]
    try:
        yield
    finally:
        for task in tasks:
            _ = task.cancel()
        _ = await asyncio.wait(tasks)


async def _keep_running(name: str, work: Callable[[], Awaitable[None]]) -> None:
    """Um defeito inesperado em uma rodada não pode calar a tarefa até o próximo deploy."""
    while True:
        (error,) = await asyncio.gather(work(), return_exceptions=True)
        logger.critical("background_task_crashed", exc_info=error, extra={"task": name})
        await asyncio.sleep(_RESTART_PAUSE_SECONDS)


@contextmanager
def _on_stop_signal(stop: Callable[[], None]) -> Generator[None]:
    """O uvicorn só avisa o app depois que as conexões fecham; sem isto, um SSE aberto atrasaria o desligamento."""
    if threading.current_thread() is not threading.main_thread():
        yield
        return
    loop = asyncio.get_running_loop()
    previous = {number: signal.getsignal(number) for number in _STOP_SIGNALS}

    def handle(number: int, frame: FrameType | None) -> None:
        _ = loop.call_soon_threadsafe(stop)
        handler = previous[signal.Signals(number)]
        if callable(handler):
            cast("Callable[[int, FrameType | None], None]", handler)(number, frame)

    for number in _STOP_SIGNALS:
        _ = signal.signal(number, handle)
    try:
        yield
    finally:
        for number, handler in previous.items():
            _ = signal.signal(number, handler)
