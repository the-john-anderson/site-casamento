"""Middlewares em ASGI puro: nenhum deles segura a resposta, então o streaming funciona."""

import time
from typing import TYPE_CHECKING, Final, cast
from uuid import UUID

from starlette.datastructures import Headers, MutableHeaders

from app.api.problems import SECURITY_HEADERS, domain_problem
from app.domain.errors import PayloadTooLargeError, RateLimitedError
from app.infra.logging import log_access
from app.infra.request_context import (
    RequestContext,
    current_request_context,
    new_request_id,
    set_request_context,
    trace_id_from,
)

if TYPE_CHECKING:
    from collections.abc import Awaitable, Callable

    from starlette.types import ASGIApp, Message, Receive, Scope, Send

    from app.api.services import ClientIpResolver, RateLimits

_MAX_LENGTH_DIGITS: Final = 18
_ORDERS_PATH: Final = "/api/orders"
# O webhook tem token próprio e não pode perder eventos: quem o inunda sem o token para no limite do nginx. O outro
# não faz nada além de responder. Já o /api/ready consulta o banco, então conta como qualquer rota.
_UNLIMITED_PATHS: Final = frozenset({"/api/webhooks/asaas", "/api/health"})


class RequestContextMiddleware:
    """Identifica a requisição e escreve uma linha de acesso no fim, mesmo se der erro."""

    def __init__(self, app: ASGIApp, *, resolve_client_ip: ClientIpResolver) -> None:
        self._app: ASGIApp = app
        self._resolve_client_ip: ClientIpResolver = resolve_client_ip

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        client = cast("tuple[str, int] | None", scope.get("client"))
        context = RequestContext(
            request_id=new_request_id(),
            trace_id=trace_id_from(headers.get("traceparent")),
            path=cast("str", scope["path"]),
            client_ip=self._resolve_client_ip(client[0] if client else None, headers),
        )
        set_request_context(context)
        status = 500
        started = time.perf_counter()

        async def send_with_id(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = cast("int", message["status"])
                MutableHeaders(scope=message)["X-Request-ID"] = context.request_id
            await send(message)

        try:
            await self._app(scope, receive, send_with_id)
        finally:
            log_access(
                method=cast("str", scope["method"]),
                path=context.path,
                status=status,
                duration_ms=round((time.perf_counter() - started) * 1000, 2),
                email=context.admin_email,
            )


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self._app: ASGIApp = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        async def send_secured(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for name, value in SECURITY_HEADERS.items():
                    _ = headers.setdefault(name, value)
            await send(message)

        await self._app(scope, receive, send_secured)


class RateLimitMiddleware:
    """Responde 429 antes de ler o corpo."""

    def __init__(
        self, app: ASGIApp, *, limits: RateLimits, is_known_uncharged: Callable[[UUID], Awaitable[bool]]
    ) -> None:
        self._app: ASGIApp = app
        self._limits: RateLimits = limits
        self._is_known_uncharged: Callable[[UUID], Awaitable[bool]] = is_known_uncharged

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        refusal = await self._check(scope) if scope["type"] == "http" else None
        if refusal is None:
            await self._app(scope, receive, send)
            return
        await domain_problem(refusal)(scope, receive, send)

    async def _check(self, scope: Scope) -> RateLimitedError | None:
        context = current_request_context()
        if context is None or context.path in _UNLIMITED_PATHS:
            return None
        if (wait := self._limits.requests.hit(context.client_ip)) is not None:
            # Aqui não se consulta o banco: este limite existe para que uma enxurrada custe quase nada.
            return RateLimitedError(retry_after=wait)
        if scope["method"] != "POST" or context.path != _ORDERS_PATH:
            return None
        if (wait := self._limits.orders.hit(context.client_ip)) is None:
            return None
        return RateLimitedError(retry_after=wait, not_charged=await self._was_not_charged(scope))

    async def _was_not_charged(self, scope: Scope) -> bool:
        try:
            idempotency_key = UUID(Headers(scope=scope).get("idempotency-key", ""))
        except ValueError:
            return False
        return await self._is_known_uncharged(idempotency_key)


class BodyLimitMiddleware:
    """Conta os bytes que chegam de fato: o Content-Length pode faltar ou mentir."""

    def __init__(self, app: ASGIApp, *, max_bytes: int) -> None:
        self._app: ASGIApp = app
        self._max_bytes: int = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] in {"GET", "HEAD", "OPTIONS"}:
            await self._app(scope, receive, send)
            return
        declared = Headers(scope=scope).get("content-length", "0")
        # O int() recusa números com milhares de dígitos, então o tamanho do texto é conferido antes.
        if declared.isdecimal() and (len(declared) > _MAX_LENGTH_DIGITS or int(declared) > self._max_bytes):
            await domain_problem(PayloadTooLargeError())(scope, receive, send)
            return
        # O limite é pequeno, então o corpo inteiro cabe na memória e é entregue de uma vez.
        body = bytearray()
        more = True
        while more:
            message = await receive()
            if message["type"] != "http.request":
                return
            body += cast("bytes", message.get("body", b""))
            if len(body) > self._max_bytes:
                await domain_problem(PayloadTooLargeError())(scope, receive, send)
                return
            more = cast("bool", message.get("more_body", False))
        delivered = False

        async def replay() -> Message:
            nonlocal delivered
            if delivered:
                return await receive()
            delivered = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        await self._app(scope, replay, send)
