"""Acompanhar o pedido com a credencial do convidado."""

from typing import TYPE_CHECKING

from app.application.order_tokens import token_matches
from app.domain.errors import NotFoundError

if TYPE_CHECKING:
    from app.domain.models import Order, OrderId, OrderStatus
    from app.domain.ports import OrderRepository


class OrderQueries:
    def __init__(self, orders: OrderRepository) -> None:
        self._orders: OrderRepository = orders

    async def authorize(self, order_id: OrderId, token: str | None) -> None:
        """Pedido inexistente e credencial errada dão o mesmo 404, para não revelar quais ids existem."""
        hashes = await self._orders.token_hashes(order_id)
        if token is None or not token_matches(token, hashes):
            raise NotFoundError

    async def get(self, order_id: OrderId, token: str | None) -> Order:
        await self.authorize(order_id, token)
        order = await self._orders.get(order_id)
        if order is None:
            raise NotFoundError
        return order

    async def status(self, order_id: OrderId) -> OrderStatus:
        status = await self._orders.get_status(order_id)
        if status is None:
            raise NotFoundError
        return status
