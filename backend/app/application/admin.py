from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from uuid import UUID

    from app.domain.models import Order, SalesSummary
    from app.domain.ports import AdminRepository


@dataclass(frozen=True, slots=True)
class OrderPage:
    orders: tuple[Order, ...]
    next_before: UUID | None


class AdminService:
    def __init__(self, repository: AdminRepository) -> None:
        self._repository: AdminRepository = repository

    async def summary(self) -> SalesSummary:
        return await self._repository.summary()

    async def orders(self, *, before: UUID | None, limit: int) -> OrderPage:
        found = await self._repository.list_orders(before=before, limit=limit + 1)
        orders = found[:limit]
        return OrderPage(orders, orders[-1].id if len(found) > limit else None)
