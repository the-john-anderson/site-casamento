"""Faxina dos pedidos que ficaram pendentes sem que o gateway tenha registrado a cobrança."""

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
        expired = await self._checkout.expire_unconfirmed(attempted_before=datetime.now(UTC) - UNCONFIRMED_TTL)
        for order_id in expired:
            logger.info("order_expired_without_charge", extra={"order_id": str(order_id)})
            self._notifier.notify(order_id)
        return len(expired)
