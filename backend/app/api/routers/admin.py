from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request
from pydantic import TypeAdapter

from app.api.body import read_json
from app.api.openapi import ADMIN, problems, requires
from app.api.schemas import AdminMuralView, AdminOrdersView, AdminOrderView, HideEntry
from app.api.services import Services
from app.domain.models import AdminMuralEntry, OrderId, SalesSummary
from app.infra.request_context import current_request_context

_hide_commands: TypeAdapter[HideEntry] = TypeAdapter(HideEntry)

Before = Annotated[UUID | None, Query()]
Limit = Annotated[int, Query(ge=1, le=100)]


def build_admin_router(services: Services) -> APIRouter:
    async def require_admin(
        cf_access_jwt_assertion: Annotated[str | None, Header(include_in_schema=False)] = None,
    ) -> None:
        email = await services.authenticate_admin(cf_access_jwt_assertion)
        context = current_request_context()
        if context is not None:
            context.admin_email = email

    router = APIRouter(
        prefix="/admin",
        dependencies=[Depends(require_admin)],
        responses=problems("unauthorized", "forbidden", "rate-limited"),
    )
    secured = requires(ADMIN)

    @router.get("/summary", openapi_extra=secured)
    async def summary() -> SalesSummary:
        return await services.admin.summary()

    @router.get("/orders", openapi_extra=secured, responses=problems("validation"))
    async def orders(before: Before = None, limit: Limit = 50) -> AdminOrdersView:
        return AdminOrdersView.build(await services.admin.orders(before=before, limit=limit))

    @router.delete(
        "/orders/{order_id}/personal-data",
        openapi_extra=secured,
        responses=problems("not-found", "order-pending", "validation"),
    )
    async def anonymize(order_id: UUID) -> AdminOrderView:
        return AdminOrderView.build(await services.admin.anonymize(OrderId(order_id)))

    @router.get("/mural", openapi_extra=secured, responses=problems("validation"))
    async def mural(before: Before = None, limit: Limit = 50) -> AdminMuralView:
        return AdminMuralView.build(await services.mural.admin_page(before=before, limit=limit))

    @router.patch(
        "/mural/{entry_id}",
        openapi_extra=secured,
        responses=problems("not-found", "payload-too-large", "validation"),
    )
    async def hide_entry(entry_id: UUID, request: Request) -> AdminMuralEntry:
        command = await read_json(request, _hide_commands)
        return await services.mural.set_hidden(entry_id, hidden=command.hidden)

    return router
