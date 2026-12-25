"""Logs em JSON (uma linha por evento) com redação automática."""

import json
import logging
import re
import sys
from collections.abc import MutableMapping
from typing import TYPE_CHECKING, Final

import structlog

from app.infra.redaction import redact, redact_field
from app.infra.request_context import current_request_context

if TYPE_CHECKING:
    from collections.abc import Callable

    from structlog.typing import Processor

type Event = MutableMapping[str, object]

_ACCESS_FIELDS: Final = ("ts", "request_id", "trace_id", "email", "method", "path", "status", "duration_ms")
_ACCESS_LOGGER: Final = "pokemart.access"
# Cópia da mensagem com códigos de cor do terminal, que o uvicorn anexa a cada linha.
_UVICORN_COLOR_KEY: Final = "color_message"
_STRUCTURAL_KEYS: Final = frozenset({"ts", "request_id", "trace_id", "level", "logger"})
# As rotas do site têm menos de 100 caracteres. O resto é de quem escreveu um caminho qualquer.
_MAX_PATH: Final = 256
# Os controles que o JSON não obriga a escapar: num terminal, reescreveriam as linhas de quem lê o log.
_TERMINAL_CONTROLS: Final = {
    code: f"\\u{code:04x}"
    for code in (*range(0x7F, 0xA0), 0x200E, 0x200F, *range(0x2028, 0x202F), *range(0x2066, 0x206A))
}


def _to_json(event: object, *, default: Callable[[object], object]) -> str:
    return json.dumps(event, default=default, ensure_ascii=False).translate(_TERMINAL_CONTROLS)


def redact_event(_logger: object, _method: str, event: Event) -> Event:
    return {
        key: value if key in _STRUCTURAL_KEYS else redact_field(key, value)
        for key, value in event.items()
        if key != _UVICORN_COLOR_KEY
    }


def add_request_context(_logger: object, _method: str, event: Event) -> Event:
    context = current_request_context()
    if context is not None:
        event["request_id"] = context.request_id
        event["trace_id"] = context.trace_id
    return event


def _shape_access_event(_logger: object, _method: str, event: Event) -> Event:
    """Só os campos do plano. O e-mail aqui é o do admin verificado, por isso não passa pela redação."""
    shaped: Event = {}
    for name in _ACCESS_FIELDS:
        value: object = event.get(name)
        shaped[name] = value if name in _STRUCTURAL_KEYS or name == "email" else redact(value)
    return shaped


def _formatter(*processors: Processor) -> structlog.stdlib.ProcessorFormatter:
    timestamper = structlog.processors.TimeStamper(fmt="iso", utc=True, key="ts")
    return structlog.stdlib.ProcessorFormatter(
        foreign_pre_chain=[
            structlog.stdlib.add_log_level,
            structlog.stdlib.add_logger_name,
            structlog.stdlib.ExtraAdder(),
            timestamper,
            add_request_context,
        ],
        processors=[
            structlog.stdlib.ProcessorFormatter.remove_processors_meta,
            *processors,
            structlog.processors.JSONRenderer(serializer=_to_json),
        ],
    )


def configure_logging(level: str) -> None:
    app_handler = logging.StreamHandler(sys.stdout)
    app_handler.setFormatter(
        _formatter(
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            redact_event,
        )
    )
    root = logging.getLogger()
    root.handlers = [app_handler]
    root.setLevel(level)

    access_handler = logging.StreamHandler(sys.stdout)
    access_handler.setFormatter(_formatter(_shape_access_event))
    access = logging.getLogger(_ACCESS_LOGGER)
    access.handlers = [access_handler]
    access.setLevel(logging.INFO)
    access.propagate = False

    # O uvicorn instala os próprios handlers; tudo passa pelo nosso formato, e o access log é o nosso.
    for name in ("uvicorn", "uvicorn.error"):
        logger = logging.getLogger(name)
        logger.handlers = []
        logger.propagate = True
    uvicorn_access = logging.getLogger("uvicorn.access")
    uvicorn_access.handlers = []
    uvicorn_access.propagate = False
    for noisy in ("httpx", "httpcore", "aiosqlite"):
        logging.getLogger(noisy).setLevel(logging.WARNING)


def log_access(*, method: str, path: str, status: int, duration_ms: float, email: str | None) -> None:
    logging.getLogger(_ACCESS_LOGGER).info(
        "access",
        extra={"method": method, "path": _short(path), "status": status, "duration_ms": duration_ms, "email": email},
    )


def _short(path: str) -> str:
    """Corta antes de filtrar: o filtro custa mais em texto longo. O corte não deixa a ponta de um número no log."""
    return path if len(path) <= _MAX_PATH else re.sub(r"[\d ./-]+$", "", path[:_MAX_PATH]) + "..."
