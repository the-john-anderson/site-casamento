from contextlib import asynccontextmanager
from typing import TYPE_CHECKING

from fastapi import FastAPI

from app.api.middleware import (
    BodyLimitMiddleware,
    RateLimitMiddleware,
    RequestContextMiddleware,
    SecurityHeadersMiddleware,
)
from app.api.openapi import complete_openapi
from app.api.problems import install_error_handlers
from app.api.routers.admin import build_admin_router
from app.api.routers.orders import build_dev_router, build_orders_router
from app.api.routers.public import build_public_router

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator

    from app.api.services import Services


def create_app(services: Services) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncGenerator[None]:
        async with services.lifespan():
            yield

    options = services.options
    app = FastAPI(
        title="Poké Mart de Casamento",
        version="1.0.0",
        lifespan=lifespan,
        openapi_url="/api/openapi.json" if options.docs_enabled else None,
        docs_url="/api/docs" if options.docs_enabled else None,
        redoc_url=None,
        redirect_slashes=False,
        # A telemetria embutida exportaria mensagens de exceção sem passar pela nossa redação.
        telemetry={"tracing": False, "metrics": False, "logs": False, "auto_configure": False},
    )
    install_error_handlers(app)
    app.include_router(build_public_router(services), prefix="/api")
    app.include_router(build_orders_router(services), prefix="/api")
    app.include_router(build_admin_router(services), prefix="/api")
    if options.dev_routes_enabled:
        app.include_router(build_dev_router(services), prefix="/api")
    if options.docs_enabled:
        complete_openapi(app)
    # O último adicionado é o mais externo.
    app.add_middleware(BodyLimitMiddleware, max_bytes=options.max_body_bytes)
    app.add_middleware(
        RateLimitMiddleware, limits=services.rate_limits, is_known_uncharged=services.checkout.is_known_uncharged
    )
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestContextMiddleware, resolve_client_ip=services.resolve_client_ip)
    return app
