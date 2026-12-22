"""Avisos dentro do processo para o SSE reagir na hora. Perder um aviso só atrasa: a verdade está no banco."""

import asyncio
from contextlib import contextmanager
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import Generator

    from app.domain.models import OrderId


class InProcessNotifier:
    def __init__(self) -> None:
        self._waiters: dict[OrderId, set[asyncio.Event]] = {}
        self._closed: bool = False

    @property
    def closed(self) -> bool:
        return self._closed

    def notify(self, order_id: OrderId) -> None:
        for event in self._waiters.get(order_id, ()):
            event.set()

    @contextmanager
    def subscribe(self, order_id: OrderId) -> Generator[asyncio.Event]:
        event = asyncio.Event()
        self._waiters.setdefault(order_id, set()).add(event)
        try:
            yield event
        finally:
            waiters = self._waiters[order_id]
            waiters.discard(event)
            if not waiters:
                del self._waiters[order_id]

    def close(self) -> None:
        """Desligamento: acorda todos os streams para que terminem."""
        self._closed = True
        for waiters in self._waiters.values():
            for event in waiters:
                event.set()
