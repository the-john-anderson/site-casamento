"""Leitura do corpo JSON direto dos bytes, em modo estrito e sem ecoar o valor recebido nos erros."""

from typing import TYPE_CHECKING

from pydantic import TypeAdapter, ValidationError

from app.api.problems import field_errors
from app.domain.errors import FieldError, InvalidInputError

if TYPE_CHECKING:
    from fastapi import Request


async def read_json[T](request: Request, adapter: TypeAdapter[T]) -> T:
    media_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    if media_type != "application/json":
        # Também impede formulários de outro site, que não conseguem enviar application/json sem preflight.
        raise InvalidInputError(errors=(FieldError("", "Envie o corpo como application/json."),))
    try:
        return adapter.validate_json(await request.body())
    except ValidationError as exc:
        details = [dict(error) for error in exc.errors(include_url=False, include_context=False, include_input=False)]
        raise InvalidInputError(errors=field_errors(details)) from None
