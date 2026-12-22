"""Corpo JSON para APIs externas, com `Decimal` escrito como número exato (o `json` padrão exigiria `float`)."""

import json
from collections.abc import Iterable, Mapping
from decimal import Decimal
from typing import cast


def encode_json(value: object) -> bytes:
    return _encode(value).encode()


def _encode(value: object) -> str:
    match value:
        case Decimal():
            return f"{value:f}"
        case Mapping():
            items = cast("Mapping[str, object]", value).items()
            return "{" + ",".join(f"{json.dumps(name)}:{_encode(item)}" for name, item in items) + "}"
        case list() | tuple():
            return "[" + ",".join(_encode(item) for item in cast("Iterable[object]", value)) + "]"
        case _:
            return json.dumps(value, ensure_ascii=False)
