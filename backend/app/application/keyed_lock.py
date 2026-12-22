"""Trava por chave dentro do processo; combina com o worker único do uvicorn."""

import asyncio
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator


class KeyedLock[K]:
    def __init__(self) -> None:
        self._entries: dict[K, tuple[asyncio.Lock, int]] = {}

    def is_held(self, key: K) -> bool:
        return key in self._entries

    @asynccontextmanager
    async def hold(self, key: K) -> AsyncGenerator[None]:
        lock, users = self._entries.get(key, (asyncio.Lock(), 0))
        self._entries[key] = (lock, users + 1)
        try:
            async with lock:
                yield
        finally:
            _, users = self._entries[key]
            if users == 1:
                del self._entries[key]
            else:
                self._entries[key] = (lock, users - 1)
