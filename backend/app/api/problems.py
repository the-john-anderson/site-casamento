"""Erros em `application/problem+json` (RFC 9457). O valor recebido nunca volta na resposta."""

import logging
from http import HTTPStatus
from typing import TYPE_CHECKING, Final, cast

from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.domain.errors import DomainError, FieldError, InvalidInputError, RateLimitedError
from app.infra.request_context import current_request_context

if TYPE_CHECKING:
    from collections.abc import Mapping, Sequence

    from fastapi import FastAPI, Request

logger = logging.getLogger(__name__)

SECURITY_HEADERS: Final = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
}

PROBLEM_MEDIA_TYPE: Final = "application/problem+json"
STATUS_BY_SLUG: Final = {
    "validation": HTTPStatus.UNPROCESSABLE_CONTENT,
    "unknown-item": HTTPStatus.UNPROCESSABLE_CONTENT,
    "message-rejected": HTTPStatus.UNPROCESSABLE_CONTENT,
    "immortal-needs-message": HTTPStatus.UNPROCESSABLE_CONTENT,
    "privacy-outdated": HTTPStatus.UNPROCESSABLE_CONTENT,
    "total-changed": HTTPStatus.UNPROCESSABLE_CONTENT,
    "below-floor": HTTPStatus.UNPROCESSABLE_CONTENT,
    "above-limit": HTTPStatus.UNPROCESSABLE_CONTENT,
    "installments-invalid": HTTPStatus.UNPROCESSABLE_CONTENT,
    "idempotency-key-missing": HTTPStatus.BAD_REQUEST,
    "idempotency-conflict": HTTPStatus.CONFLICT,
    "order-pending": HTTPStatus.CONFLICT,
    "payment-declined": HTTPStatus.PAYMENT_REQUIRED,
    "payment-unavailable": HTTPStatus.SERVICE_UNAVAILABLE,
    "rate-limited": HTTPStatus.TOO_MANY_REQUESTS,
    "payload-too-large": HTTPStatus.CONTENT_TOO_LARGE,
    "not-found": HTTPStatus.NOT_FOUND,
    "unauthorized": HTTPStatus.UNAUTHORIZED,
    "forbidden": HTTPStatus.FORBIDDEN,
}
TITLES: Final = {
    "validation": "Dados inválidos",
    "unknown-item": "Item desconhecido",
    "message-rejected": "Recado recusado",
    "immortal-needs-message": "Faltou o recado",
    "privacy-outdated": "Termos atualizados",
    "total-changed": "Valor atualizado",
    "below-floor": "Valor abaixo do mínimo",
    "above-limit": "Valor acima do limite",
    "installments-invalid": "Parcelamento inválido",
    "idempotency-key-missing": "Faltou a chave de idempotência",
    "idempotency-conflict": "Pedido em conflito",
    "order-pending": "Pedido aguardando pagamento",
    "payment-declined": "Pagamento recusado",
    "payment-unavailable": "Pagamento indisponível",
    "rate-limited": "Muitas tentativas",
    "payload-too-large": "Pedido grande demais",
    "not-found": "Não encontrado",
    "unauthorized": "Não autorizado",
    "forbidden": "Acesso negado",
    "method-not-allowed": "Método não permitido",
    "internal": "Erro interno",
}
_FIELD_MESSAGES: Final = {
    "missing": "Campo obrigatório.",
    "extra_forbidden": "Há um campo não reconhecido aqui.",
    "json_invalid": "O corpo não é um JSON válido.",
    "string_too_short": "Texto curto demais.",
    "string_too_long": "Texto longo demais.",
    "too_short": "Escolha pelo menos um.",
    "too_long": "Passou da quantidade permitida.",
    "union_tag_invalid": "Opção inválida.",
    "union_tag_not_found": "Escolha uma opção.",
    "enum": "Opção inválida.",
    "literal_error": "Opção inválida.",
}
# Erros criados por nós já trazem um texto seguro em pt-BR.
_OWN_ERRORS: Final = frozenset(
    {"money_format", "plain_text", "cpf", "card_number", "cvv", "card_expired", "duplicate_item"}
)
# O Pydantic põe a variante da união no caminho; para o cliente o campo é `payment.card`.
_UNION_TAGS: Final = frozenset({"pix", "credit_card"})


def problem_response(
    slug: str,
    detail: str,
    *,
    status: int | None = None,
    errors: Sequence[FieldError] = (),
    headers: Mapping[str, str] | None = None,
    not_charged: bool = False,
) -> JSONResponse:
    context = current_request_context()
    code = status or STATUS_BY_SLUG.get(slug, HTTPStatus.INTERNAL_SERVER_ERROR)
    content: dict[str, object] = {
        "type": f"urn:pokemart:error:{slug}",
        "title": TITLES[slug],
        "status": int(code),
        "detail": detail,
        "instance": context.path if context else "",
        "request_id": context.request_id if context else "",
        "trace_id": context.trace_id if context else "",
    }
    if errors:
        content["errors"] = [{"field": error.field, "message": error.message} for error in errors]
    if not_charged:
        content["not_charged"] = True
    return JSONResponse(content, status_code=code, headers=headers, media_type=PROBLEM_MEDIA_TYPE)


def domain_problem(error: DomainError) -> JSONResponse:
    headers = {"Retry-After": str(error.retry_after)} if isinstance(error, RateLimitedError) else None
    return problem_response(
        error.slug, error.detail, errors=error.errors, headers=headers, not_charged=error.not_charged
    )


def field_errors(details: Sequence[Mapping[str, object]]) -> tuple[FieldError, ...]:
    return tuple(_field_error(detail) for detail in details)


def _field_error(detail: Mapping[str, object]) -> FieldError:
    kind = str(detail.get("type"))
    location = cast("tuple[str | int, ...]", detail["loc"])
    parts = [str(part) for part in location if part not in _UNION_TAGS]
    if kind == "extra_forbidden":
        # O nome do campo extra foi escrito por quem chamou, então também não é repetido.
        parts = parts[:-1]
    message = str(detail.get("msg")) if kind in _OWN_ERRORS else _FIELD_MESSAGES.get(kind, "Valor inválido.")
    return FieldError(".".join(parts), message)


async def _handle_domain(_request: Request, exc: Exception) -> JSONResponse:
    return domain_problem(exc) if isinstance(exc, DomainError) else await _handle_unexpected(_request, exc)


async def _handle_validation(_request: Request, exc: Exception) -> JSONResponse:
    details = cast("Sequence[Mapping[str, object]]", exc.errors()) if isinstance(exc, RequestValidationError) else ()
    # O primeiro trecho é a origem ("query", "path"), que não faz parte do nome do campo.
    errors = tuple(FieldError(error.field.partition(".")[2], error.message) for error in field_errors(details))
    return domain_problem(InvalidInputError(errors=errors))


async def _handle_http(_request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, HTTPException):
        return await _handle_unexpected(_request, exc)
    if exc.status_code == HTTPStatus.NOT_FOUND:
        return problem_response("not-found", "Não encontramos o que você procura.")
    if exc.status_code == HTTPStatus.METHOD_NOT_ALLOWED:
        return problem_response(
            "method-not-allowed", "Este endereço não aceita esse método.", status=exc.status_code, headers=exc.headers
        )
    return problem_response("validation", "Não entendemos a requisição.", status=exc.status_code)


async def _handle_unexpected(_request: Request, exc: Exception) -> JSONResponse:
    logger.error("unhandled_error", exc_info=exc)
    # O Starlette responde a este erro por fora dos nossos middlewares, então os cabeçalhos vão aqui.
    context = current_request_context()
    headers = {**SECURITY_HEADERS, "X-Request-ID": context.request_id if context else ""}
    return problem_response("internal", DomainError.default_detail, headers=headers)


def install_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(DomainError, _handle_domain)
    app.add_exception_handler(RequestValidationError, _handle_validation)
    app.add_exception_handler(HTTPException, _handle_http)
    app.add_exception_handler(Exception, _handle_unexpected)
