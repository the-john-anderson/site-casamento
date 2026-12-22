"""Dados da requisição atual, visíveis para logs, erros e limites sem passar parâmetros por toda parte."""

import re
import secrets
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Final
from uuid import uuid7

_TRACEPARENT: Final = re.compile(r"[0-9a-f]{2}-(?P<trace>[0-9a-f]{32})-(?P<span>[0-9a-f]{16})-[0-9a-f]{2}")


@dataclass(slots=True)
class RequestContext:
    request_id: str
    trace_id: str
    path: str
    client_ip: str
    admin_email: str | None = None


_current: ContextVar[RequestContext | None] = ContextVar("request_context", default=None)


def set_request_context(context: RequestContext) -> None:
    _ = _current.set(context)


def current_request_context() -> RequestContext | None:
    return _current.get()


def new_request_id() -> str:
    return str(uuid7())


def trace_id_from(traceparent: str | None) -> str:
    """Continua o trace W3C recebido ou começa um novo se o cabeçalho for inválido."""
    match = _TRACEPARENT.fullmatch(traceparent or "")
    if match and not traceparent_is_empty(match):
        return match["trace"]
    return secrets.token_hex(16)


def traceparent_is_empty(match: re.Match[str]) -> bool:
    return match[0].startswith("ff") or not match["trace"].strip("0") or not match["span"].strip("0")
