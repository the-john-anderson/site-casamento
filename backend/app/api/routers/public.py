"""Rotas sem credencial: saúde, catálogo, mural e webhook."""

import hmac
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Query, Request
from fastapi.responses import JSONResponse

from app.api.openapi import WEBHOOK_TOKEN, problem, problems, requires
from app.api.problems import problem_response
from app.api.schemas import CatalogView, MuralView, Received, Status
from app.api.services import Services
from app.domain.errors import UnauthorizedError


def build_public_router(services: Services) -> APIRouter:
    router = APIRouter()
    catalog_view = CatalogView.build(services.catalog, services.limits, services.capabilities)
    webhook_token = services.options.webhook_token.get_secret_value().encode()

    @router.get("/health")
    async def health() -> Status:
        return Status(status="ok")

    @router.get("/ready", response_model=Status, responses={503: problem("Banco de dados fora do ar")})
    async def ready() -> Status | JSONResponse:
        if await services.is_ready():
            return Status(status="ok")
        return problem_response("internal", "O banco de dados não respondeu.", status=503)

    @router.get("/catalog", responses=problems("rate-limited"))
    async def catalog() -> CatalogView:
        return catalog_view

    @router.get("/mural", responses=problems("validation", "rate-limited"))
    async def mural(
        before: Annotated[UUID | None, Query()] = None, limit: Annotated[int, Query(ge=1, le=50)] = 20
    ) -> MuralView:
        return MuralView.build(await services.mural.public_page(before=before, limit=limit))

    @router.post(
        "/webhooks/asaas",
        openapi_extra=requires(WEBHOOK_TOKEN),
        responses=problems("unauthorized", "payload-too-large", "validation"),
    )
    async def asaas_webhook(
        request: Request, asaas_access_token: Annotated[str | None, Header(include_in_schema=False)] = None
    ) -> Received:
        if not hmac.compare_digest((asaas_access_token or "").encode(), webhook_token):
            raise UnauthorizedError
        _ = await services.payment_events.handle(services.parse_webhook(await request.body()))
        return Received()

    return router
