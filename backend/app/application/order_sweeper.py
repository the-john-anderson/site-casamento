"""Faxina dos pedidos pendentes que o gateway não conhece e dos que terminaram há tempos sem pagamento."""

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Final

from app.domain.errors import StorageError

if TYPE_CHECKING:
    from app.application.checkout import CheckoutService
    from app.domain.ports import OrderNotifier

logger = logging.getLogger(__name__)

# Conta da última tentativa de cobrança. Bem acima do que ela pode demorar e do atraso normal de um webhook.
UNCONFIRMED_TTL: Final = timedelta(hours=1)
# Folga para um pagamento atrasado ainda achar o pedido. A Política de Privacidade cita este prazo.
UNPAID_TTL: Final = timedelta(days=30)
_INTERVAL_SECONDS: Final = 300.0


class OrderSweeper:
    def __init__(self, *, checkout: CheckoutService, notifier: OrderNotifier) -> None:
        self._checkout: CheckoutService = checkout
        self._notifier: OrderNotifier = notifier

    async def run(self) -> None:
        while True:
            try:
                _ = await self.sweep()
            except StorageError:
                logger.exception("order_sweep_storage_failed")
            await asyncio.sleep(_INTERVAL_SECONDS)

    async def sweep(self) -> int:
        now = datetime.now(UTC)
        if forgotten := await self._checkout.forget_unpaid(created_before=now - UNPAID_TTL):
            logger.info("unpaid_orders_deleted", extra={"count": forgotten})
        expired = await self._checkout.expire_unconfirmed(attempted_before=now - UNCONFIRMED_TTL)
        for order_id in expired:
            logger.info("order_expired_without_charge", extra={"order_id": str(order_id)})
            self._notifier.notify(order_id)
        return len(expired)
