import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING

from app.domain.errors import NotFoundError, OrderPendingError

if TYPE_CHECKING:
    from uuid import UUID

    from app.application.keyed_lock import KeyedLock
    from app.domain.models import Order, OrderId, SalesSummary
    from app.domain.ports import AdminRepository

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class OrderPage:
    orders: tuple[Order, ...]
    next_before: UUID | None


class AdminService:
    def __init__(self, repository: AdminRepository, *, order_locks: KeyedLock[OrderId]) -> None:
        self._repository: AdminRepository = repository
        self._order_locks: KeyedLock[OrderId] = order_locks

    async def summary(self) -> SalesSummary:
        return await self._repository.summary()

    async def orders(self, *, before: UUID | None, limit: int) -> OrderPage:
        found = await self._repository.list_orders(before=before, limit=limit + 1)
        orders = found[:limit]
        return OrderPage(orders, orders[-1].id if len(found) > limit else None)

    async def anonymize(self, order_id: OrderId) -> Order:
        """Atende o pedido de eliminação do titular (LGPD, art. 18). Repetir não muda nada."""
        now = datetime.now(UTC)
        # A mesma trava da fila de e-mails: o que já está saindo termina antes, e nada sai depois.
        async with self._order_locks.hold(order_id):
            order = await self._repository.anonymize_order(order_id, at=now)
        if order is None:
            raise NotFoundError
        if order.anonymized_at is None:
            raise OrderPendingError
        if order.anonymized_at == now:
            logger.info("order_anonymized", extra={"order_id": str(order_id)})
        # Também ao repetir: se a limpeza do arquivo falhou da primeira vez, é aqui que ela se completa.
        await self._repository.scrub()
        return order
