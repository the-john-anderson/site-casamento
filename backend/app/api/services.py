"""Tudo que as rotas precisam, montado na inicialização e recebido por parâmetro."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING

from starlette.datastructures import Headers

from app.domain.models import Catalog, PaymentCapabilities, PaymentEvent

if TYPE_CHECKING:
    from contextlib import AbstractAsyncContextManager

    from pydantic import SecretStr

    from app.api.order_events import OrderStreams
    from app.application.admin import AdminService
    from app.application.checkout import CheckoutService, OrderLimits
    from app.application.mural import MuralService
    from app.application.orders import OrderQueries
    from app.application.payment_events import PaymentEventService
    from app.application.pix_recovery import PixRecovery
    from app.infra.security.rate_limit import SlidingWindowLimiter

type ClientIpResolver = Callable[[str | None, Headers], str]
type AdminAuthenticate = Callable[[str | None], Awaitable[str]]
type WebhookParser = Callable[[bytes], PaymentEvent]


@dataclass(frozen=True, slots=True)
class ApiOptions:
    cookie_secure: bool
    docs_enabled: bool
    dev_routes_enabled: bool
    max_body_bytes: int
    webhook_token: SecretStr


@dataclass(frozen=True, slots=True)
class RateLimits:
    """Por IP: um limite geral e outro, estrito, para fechar pedidos (freia teste de cartão roubado)."""

    requests: SlidingWindowLimiter
    orders: SlidingWindowLimiter


@dataclass(frozen=True, slots=True)
class Services:
    options: ApiOptions
    catalog: Catalog
    limits: OrderLimits
    capabilities: PaymentCapabilities
    checkout: CheckoutService
    order_queries: OrderQueries
    order_streams: OrderStreams
    payment_events: PaymentEventService
    pix_recovery: PixRecovery
    mural: MuralService
    admin: AdminService
    authenticate_admin: AdminAuthenticate
    parse_webhook: WebhookParser
    resolve_client_ip: ClientIpResolver
    rate_limits: RateLimits
    is_ready: Callable[[], Awaitable[bool]]
    lifespan: Callable[[], AbstractAsyncContextManager[None]]
