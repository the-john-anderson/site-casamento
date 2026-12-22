"""Busca, fora da requisição, o QR Code que faltou quando o Pix foi criado."""

import asyncio
import logging
import time
from typing import TYPE_CHECKING, Final

from app.domain.errors import PaymentUnavailableError, StorageError

if TYPE_CHECKING:
    from collections.abc import Callable

    from app.application.checkout import CheckoutService
    from app.domain.models import Order, OrderId

logger = logging.getLogger(__name__)

RETRY_SECONDS: Final = 10.0


class PixRecovery:
    def __init__(self, checkout: CheckoutService, *, clock: Callable[[], float] = time.monotonic) -> None:
        self._checkout: CheckoutService = checkout
        self._clock: Callable[[], float] = clock
        self._pending: asyncio.Queue[OrderId] = asyncio.Queue()
        self._next_at: dict[OrderId, float] = {}

    def request(self, order: Order) -> None:
        """Agenda a busca se faltar o QR Code, no máximo uma por pedido a cada `RETRY_SECONDS`. Nunca espera."""
        now = self._clock()
        if not order.lacks_pix_code or now < self._next_at.get(order.id, now):
            return
        self._next_at = {order_id: at for order_id, at in self._next_at.items() if at > now}
        self._next_at[order.id] = now + RETRY_SECONDS
        self._pending.put_nowait(order.id)

    async def run(self) -> None:
        # Uma tarefa por pedido: o gateway lento em um não segura os outros.
        async with asyncio.TaskGroup() as lookups:
            while True:
                order_id = await self._pending.get()
                _ = lookups.create_task(self._recover(order_id))

    async def _recover(self, order_id: OrderId) -> None:
        try:
            await self._checkout.recover_pix_code(order_id)
        except (PaymentUnavailableError, StorageError) as exc:
            logger.warning("pix_recovery_postponed", extra={"order_id": str(order_id), "reason": type(exc).__name__})
