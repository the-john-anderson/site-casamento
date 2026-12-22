"""Limites em memória: suficientes porque o app roda em um único processo."""

import math
import time
from collections import OrderedDict, deque
from contextlib import contextmanager
from typing import TYPE_CHECKING, Final

if TYPE_CHECKING:
    from collections.abc import Callable, Generator

_MAX_TRACKED_KEYS: Final = 10_000
_ALL_CARDS: Final = "cards"


class SlidingWindowLimiter:
    def __init__(self, *, limit: int, window_seconds: int, clock: Callable[[], float] = time.monotonic) -> None:
        self._limit: int = limit
        self._window: int = window_seconds
        self._clock: Callable[[], float] = clock
        # Em ordem de último uso, para descartar primeiro quem parou de chamar.
        self._hits: OrderedDict[str, deque[float]] = OrderedDict()

    def hit(self, key: str) -> int | None:
        """Registra a tentativa. Devolve `None` se pode seguir ou os segundos de espera."""
        now = self._clock()
        hits = self._hits.setdefault(key, deque())
        self._hits.move_to_end(key)
        while hits and hits[0] <= now - self._window:
            _ = hits.popleft()
        if len(hits) >= self._limit:
            return self._wait(hits[0], now)
        hits.append(now)
        self._forget_idle(now)
        return None

    def retry_after(self, key: str) -> int | None:
        """Os segundos de espera, sem registrar tentativa."""
        now = self._clock()
        recent = [at for at in self._hits.get(key, ()) if at > now - self._window]
        return self._wait(recent[0], now) if len(recent) >= self._limit else None

    def _wait(self, oldest: float, now: float) -> int:
        return max(1, math.ceil(oldest + self._window - now))

    def _forget_idle(self, now: float) -> None:
        while self._hits:
            oldest = next(iter(self._hits.values()))
            if oldest[-1] > now - self._window and len(self._hits) <= _MAX_TRACKED_KEYS:
                return
            _ = self._hits.popitem(last=False)


class SlidingWindowCardBrake:
    """Um contador só para o site inteiro: quem testa cartões roubados troca de endereço a cada tentativa.

    De propósito, não há teto por endereço: ele deixaria poucos endereços testarem cartões sem nunca acionar a pausa.
    O preço é alguém conseguir pausar o cartão por um tempo; o Pix segue funcionando.
    """

    def __init__(self, *, limit: int, window_seconds: int, clock: Callable[[], float] = time.monotonic) -> None:
        self._total: SlidingWindowLimiter = SlidingWindowLimiter(
            limit=limit, window_seconds=window_seconds, clock=clock
        )

    def record_decline(self) -> bool:
        if self.retry_after() is not None:
            return False
        _ = self._total.hit(_ALL_CARDS)
        return self.retry_after() is not None

    def retry_after(self) -> int | None:
        return self._total.retry_after(_ALL_CARDS)


class StreamSlots:
    """Vagas de SSE abertas ao mesmo tempo, no total e por IP."""

    def __init__(self, *, total: int, per_key: int) -> None:
        self._total: int = total
        self._per_key: int = per_key
        self._open: dict[str, int] = {}

    @contextmanager
    def hold(self, key: str) -> Generator[bool]:
        """Entrega `False` quando não há vaga."""
        if self._open.get(key, 0) >= self._per_key or sum(self._open.values()) >= self._total:
            yield False
            return
        self._open[key] = self._open.get(key, 0) + 1
        try:
            yield True
        finally:
            self._open[key] -= 1
            if self._open[key] == 0:
                del self._open[key]
