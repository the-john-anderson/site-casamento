"""Limites em memória: suficientes porque o app roda em um único processo."""

import math
import time
from collections import Counter, OrderedDict, deque
from contextlib import contextmanager
from typing import TYPE_CHECKING, Final

from app.infra.security.client_ip import client_networks, widest_network

if TYPE_CHECKING:
    from collections.abc import Callable, Generator

_MAX_TRACKED_KEYS: Final = 10_000
_ALL_CARDS: Final = "cards"
# Quanto esperar quando o que enche o freio são cobranças em andamento, que terminam em segundos.
_IN_FLIGHT_WAIT_SECONDS: Final = 30


class SlidingWindowLimiter:
    def __init__(self, *, limit: int, window_seconds: int, clock: Callable[[], float] = time.monotonic) -> None:
        self._limit: int = limit
        self._window: int = window_seconds
        self._clock: Callable[[], float] = clock
        # Em ordem de último uso, para descartar primeiro quem parou de chamar.
        self._hits: OrderedDict[str, deque[float]] = OrderedDict()

    def hit(self, key: str, *, share: int = 1) -> int | None:
        """Registra a tentativa. Devolve `None` se pode seguir ou os segundos de espera.

        `share` é quantas vezes o limite cabe nesta chave.
        """
        now = self._clock()
        hits = self._hits.setdefault(key, deque())
        self._hits.move_to_end(key)
        while hits and hits[0] <= now - self._window:
            _ = hits.popleft()
        if len(hits) >= self._limit * share:
            return self._wait(hits[0], now)
        hits.append(now)
        self._forget_idle(now)
        return None

    def recent(self, key: str) -> int:
        """Quantas tentativas ainda contam."""
        now = self._clock()
        return sum(at > now - self._window for at in self._hits.get(key, ()))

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


class ClientLimiter:
    """Conta o cliente em cada rede dele: trocar de endereço dentro do que o provedor entregou não zera nada."""

    def __init__(self, *, limit: int, window_seconds: int, clock: Callable[[], float] = time.monotonic) -> None:
        self._hits: SlidingWindowLimiter = SlidingWindowLimiter(limit=limit, window_seconds=window_seconds, clock=clock)

    def hit(self, ip: str) -> int | None:
        for network, share in client_networks(ip):
            if (wait := self._hits.hit(network, share=share)) is not None:
                return wait
        return None


class SlidingWindowCardBrake:
    """Um contador só para o site inteiro: quem testa cartões roubados troca de endereço a cada tentativa.

    Uma cobrança em andamento ocupa uma vaga até o banco responder: sem isso, muitas ao mesmo tempo passariam todas
    antes da primeira recusa. Cada rede tem uma parte do total e, quando a esgota, é ela que para, e não o site. Ainda
    assim, alguém com várias redes consegue pausar o cartão por um tempo; o Pix segue funcionando.
    """

    def __init__(
        self,
        *,
        limit: int,
        window_seconds: int,
        client_limit: int | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._limit: int = limit
        self._client_limit: int = limit if client_limit is None else min(client_limit, limit)
        self._total: SlidingWindowLimiter = SlidingWindowLimiter(
            limit=limit, window_seconds=window_seconds, clock=clock
        )
        self._clients: SlidingWindowLimiter = SlidingWindowLimiter(
            limit=self._client_limit, window_seconds=window_seconds, clock=clock
        )
        self._in_flight: Counter[str] = Counter()

    def start(self, client_ip: str) -> int | None:
        network = widest_network(client_ip)
        wait = self._total.retry_after(_ALL_CARDS) or self._clients.retry_after(network)
        if wait is not None:
            return wait
        if (
            self._total.recent(_ALL_CARDS) + self._in_flight.total() >= self._limit
            or self._clients.recent(network) + self._in_flight[network] >= self._client_limit
        ):
            return _IN_FLIGHT_WAIT_SECONDS
        self._in_flight[network] += 1
        return None

    def finish(self, client_ip: str, *, declined: bool) -> bool:
        network = widest_network(client_ip)
        self._in_flight[network] -= 1
        if self._in_flight[network] <= 0:
            del self._in_flight[network]
        if not declined:
            return False
        _ = self._clients.hit(network)
        _ = self._total.hit(_ALL_CARDS)
        return self._total.retry_after(_ALL_CARDS) is not None


class StreamSlots:
    """Vagas de SSE abertas ao mesmo tempo, no total e por cliente, em cada rede dele."""

    def __init__(self, *, total: int, per_client: int) -> None:
        self._total: int = total
        self._per_client: int = per_client
        self._used: int = 0
        self._open: Counter[str] = Counter()

    @contextmanager
    def hold(self, ip: str) -> Generator[bool]:
        """Entrega `False` quando não há vaga."""
        networks = client_networks(ip)
        if self._used >= self._total or any(
            self._open[network] >= self._per_client * share for network, share in networks
        ):
            yield False
            return
        self._used += 1
        self._open.update(network for network, _ in networks)
        try:
            yield True
        finally:
            self._used -= 1
            self._open.subtract(network for network, _ in networks)
            for network, _ in networks:
                if self._open[network] <= 0:
                    del self._open[network]
