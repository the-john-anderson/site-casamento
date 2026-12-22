"""Fila de e-mails: lê do banco, monta na hora, envia com repetição e nunca atrasa o webhook."""

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Final

from app.domain.errors import EmailDeliveryError, StorageError

if TYPE_CHECKING:
    from app.domain.models import OutboxEmail
    from app.domain.ports import EmailComposer, EmailOutbox, EmailService, OrderRepository

logger = logging.getLogger(__name__)

MAX_ATTEMPTS: Final = 8
_BATCH_SIZE: Final = 20
_POLL_SECONDS: Final = 30.0
_BASE_DELAY: Final = timedelta(seconds=30)
_MAX_DELAY: Final = timedelta(hours=1)


class EmailOutboxWorker:
    def __init__(
        self, *, outbox: EmailOutbox, orders: OrderRepository, composer: EmailComposer, service: EmailService
    ) -> None:
        self._outbox: EmailOutbox = outbox
        self._orders: OrderRepository = orders
        self._composer: EmailComposer = composer
        self._service: EmailService = service
        self._wake: asyncio.Event = asyncio.Event()

    def wake(self) -> None:
        self._wake.set()

    async def run(self) -> None:
        while True:
            self._wake.clear()
            try:
                handled = await self.process_due()
            except StorageError:
                logger.exception("email_outbox_storage_failed")
                handled = 0
            if handled < _BATCH_SIZE:
                await self._sleep()

    async def process_due(self) -> int:
        emails = await self._outbox.due_emails(now=datetime.now(UTC), limit=_BATCH_SIZE)
        for email in emails:
            await self._deliver(email)
        return len(emails)

    async def _sleep(self) -> None:
        try:
            async with asyncio.timeout(_POLL_SECONDS):
                _ = await self._wake.wait()
        except TimeoutError:
            return

    async def _deliver(self, email: OutboxEmail) -> None:
        context = {"email_id": str(email.id), "kind": email.kind.value}
        order = await self._orders.get(email.order_id)
        message = None if order is None else self._composer.compose(email, order)
        if message is None:
            logger.warning("email_without_recipient", extra=context)
            await self._outbox.mark_failed(email.id)
            return
        try:
            await self._service.send(message)
        except EmailDeliveryError as exc:
            await self._handle_failure(email, exc, context)
        else:
            await self._outbox.mark_sent(email.id, at=datetime.now(UTC))

    async def _handle_failure(self, email: OutboxEmail, exc: EmailDeliveryError, context: dict[str, str]) -> None:
        attempts = email.attempts + 1
        details = {**context, "reason": exc.reason, "attempts": attempts}
        if not exc.retryable or attempts >= MAX_ATTEMPTS:
            logger.error("email_failed", extra=details)
            await self._outbox.mark_failed(email.id)
            return
        delay = min(_BASE_DELAY * (1 << email.attempts), _MAX_DELAY)
        logger.warning("email_retry_scheduled", extra=details)
        await self._outbox.schedule_retry(email.id, next_attempt_at=datetime.now(UTC) + delay)
