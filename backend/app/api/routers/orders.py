from typing import Annotated, Final
from uuid import UUID

from fastapi import APIRouter, Cookie, Header, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import TypeAdapter

from app.api.body import read_json
from app.api.openapi import ORDER_TOKEN, problems, requires
from app.api.order_events import MEDIA_TYPE, OrderEventsResponse
from app.api.schemas import OrderView
from app.api.services import Services
from app.domain.errors import IdempotencyKeyMissingError
from app.domain.models import OrderId, PlaceOrder
from app.infra.request_context import current_request_context
from app.infra.security.client_ip import rate_limit_key

_COOKIE: Final = "order_token"
_COOKIE_MAX_AGE: Final = 7 * 24 * 60 * 60
_commands: TypeAdapter[PlaceOrder] = TypeAdapter(PlaceOrder)

OrderToken = Annotated[str | None, Cookie(include_in_schema=False)]


def build_orders_router(services: Services) -> APIRouter:
    router = APIRouter(prefix="/orders", responses=problems("validation", "rate-limited"))
    follow_errors = problems("not-found")

    @router.post(
        "",
        status_code=201,
        responses=problems(
            "idempotency-key-missing",
            "payment-declined",
            "idempotency-conflict",
            "payload-too-large",
            "payment-unavailable",
        ),
    )
    async def place_order(
        request: Request, response: Response, idempotency_key: Annotated[str | None, Header()] = None
    ) -> OrderView:
        key = _parse_key(idempotency_key)
        command = await read_json(request, _commands)
        context = current_request_context()
        placed = await services.checkout.place_order(
            command, idempotency_key=key, client_ip=context.client_ip if context else ""
        )
        response.set_cookie(
            _COOKIE,
            placed.token,
            max_age=_COOKIE_MAX_AGE,
            path=f"/api/orders/{placed.order.id}",
            secure=services.options.cookie_secure,
            httponly=True,
            samesite="strict",
        )
        return OrderView.build(placed.order)

    @router.get("/{order_id}", openapi_extra=requires(ORDER_TOKEN), responses=follow_errors)
    async def get_order(order_id: UUID, order_token: OrderToken = None) -> OrderView:
        order = await services.order_queries.get(OrderId(order_id), order_token)
        services.pix_recovery.request(order)
        return OrderView.build(order)

    @router.get(
        "/{order_id}/events",
        response_class=StreamingResponse,
        openapi_extra=requires(ORDER_TOKEN),
        responses=follow_errors | {200: {"description": "Mudanças de status em SSE", "content": {MEDIA_TYPE: {}}}},
    )
    async def order_events(order_id: UUID, order_token: OrderToken = None) -> OrderEventsResponse:
        await services.order_queries.authorize(OrderId(order_id), order_token)
        context = current_request_context()
        client_key = rate_limit_key(context.client_ip if context else "")
        return OrderEventsResponse(services.order_streams, OrderId(order_id), client_key=client_key)

    return router


def build_dev_router(services: Services) -> APIRouter:
    router = APIRouter(prefix="/dev/orders")

    @router.post("/{order_id}/confirm", status_code=204, responses=problems("not-found", "validation", "rate-limited"))
    async def confirm(order_id: UUID) -> None:
        await services.payment_events.simulate_confirmation(order_id)

    return router


def _parse_key(value: str | None) -> UUID:
    try:
        return UUID(value or "")
    except ValueError:
        raise IdempotencyKeyMissingError from None
