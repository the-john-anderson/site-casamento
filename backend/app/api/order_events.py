"""SSE do pedido: o estado vem sempre do banco; o aviso interno só antecipa a próxima leitura."""

import asyncio
import logging
from dataclasses import dataclass
from typing import TYPE_CHECKING, Final, override

from fastapi.responses import Response, StreamingResponse

from app.api.problems import domain_problem
from app.domain.errors import RateLimitedError, StorageError
from app.domain.models import FINAL_STATUSES

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator

    from starlette.types import Receive, Scope, Send

    from app.application.orders import OrderQueries
    from app.domain.models import OrderId
    from app.infra.notifier import InProcessNotifier
    from app.infra.security.rate_limit import StreamSlots

logger = logging.getLogger(__name__)

MEDIA_TYPE: Final = "text/event-stream"
_HEADERS: Final = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
_TOO_MANY_STREAMS: Final = "Há janelas demais acompanhando pedidos. Feche alguma ou espere um pouco."


@dataclass(frozen=True, slots=True)
class OrderStreams:
    queries: OrderQueries
    notifier: InProcessNotifier
    slots: StreamSlots
    max_seconds: float
    ping_seconds: float

    async def events(self, order_id: OrderId, changed: asyncio.Event) -> AsyncGenerator[str]:
        """O status ao conectar e a cada mudança, até o estado final, o prazo ou o desligamento."""
        clock = asyncio.get_running_loop()
        deadline = clock.time() + self.max_seconds
        last = None
        while True:
            # Limpa antes de ler: uma mudança durante a leitura acorda a próxima volta.
            changed.clear()
            try:
                status = await self.queries.status(order_id)
            except StorageError:
                logger.exception("order_stream_storage_failed", extra={"order_id": str(order_id)})
                return
            if status is not last:
                last = status
                yield f'event: status\ndata: {{"status":"{status.value}"}}\n\n'
            remaining = deadline - clock.time()
            if status in FINAL_STATUSES or remaining <= 0 or self.notifier.closed:
                return
            if not await _wait(changed, min(self.ping_seconds, remaining)):
                yield ": ping\n\n"


class OrderEventsResponse(Response):
    """A vaga e a inscrição duram exatamente o tempo da resposta, mesmo se o convidado cair no meio."""

    media_type: str | None = MEDIA_TYPE

    def __init__(self, streams: OrderStreams, order_id: OrderId, *, client_key: str) -> None:
        super().__init__()
        self._streams: OrderStreams = streams
        self._order_id: OrderId = order_id
        self._client_key: str = client_key

    @override
    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        streams = self._streams
        with streams.slots.hold(self._client_key) as has_slot, streams.notifier.subscribe(self._order_id) as changed:
            if has_slot:
                events = streams.events(self._order_id, changed)
                response = StreamingResponse(events, media_type=MEDIA_TYPE, headers=_HEADERS)
            else:
                response = domain_problem(RateLimitedError(_TOO_MANY_STREAMS))
            await response(scope, receive, send)


async def _wait(changed: asyncio.Event, seconds: float) -> bool:
    try:
        async with asyncio.timeout(seconds):
            return await changed.wait()
    except TimeoutError:
        return False
