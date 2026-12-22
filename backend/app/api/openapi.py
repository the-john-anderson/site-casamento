"""O que o FastAPI não deduz sozinho para o OpenAPI: erros RFC 9457, corpos lidos crus e credenciais."""

from typing import TYPE_CHECKING, Final, cast

from app.api.problems import PROBLEM_MEDIA_TYPE, STATUS_BY_SLUG, TITLES
from app.api.schemas import HideEntry
from app.domain.models import PlaceOrder
from app.infra.payments.asaas_schemas import AsaasWebhook

if TYPE_CHECKING:
    from fastapi import FastAPI

type JsonObject = dict[str, object]
type Responses = dict[int | str, JsonObject]
type Paths = dict[str, dict[str, JsonObject]]

ADMIN: Final = "admin"
ORDER_TOKEN: Final = "order_token"  # noqa: S105 - nome do esquema de segurança, não uma credencial
WEBHOOK_TOKEN: Final = "webhook_token"  # noqa: S105 - nome do esquema de segurança, não uma credencial

_SECURITY_SCHEMES: Final[JsonObject] = {
    ADMIN: {"type": "apiKey", "in": "header", "name": "Cf-Access-Jwt-Assertion"},
    ORDER_TOKEN: {"type": "apiKey", "in": "cookie", "name": "order_token"},
    WEBHOOK_TOKEN: {"type": "apiKey", "in": "header", "name": "asaas-access-token"},
}
_TEXT: Final[JsonObject] = {"type": "string"}
_PROBLEM_FIELDS: Final[JsonObject] = {
    "type": {"type": "string", "pattern": "^urn:pokemart:error:[a-z-]+$"},
    "title": _TEXT,
    "status": {"type": "integer", "minimum": 400, "maximum": 599},
    "detail": _TEXT,
    "instance": _TEXT,
    "request_id": _TEXT,
    "trace_id": _TEXT,
}
_PROBLEM: Final[JsonObject] = {
    "type": "object",
    "additionalProperties": False,
    "required": list(_PROBLEM_FIELDS),
    "properties": _PROBLEM_FIELDS
    | {
        "errors": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["field", "message"],
                "properties": {"field": _TEXT, "message": _TEXT},
            },
        },
        "not_charged": {"type": "boolean", "const": True},
    },
}
_IDEMPOTENCY_KEY: Final[list[JsonObject]] = [
    {"name": "Idempotency-Key", "in": "header", "required": True, "schema": {"type": "string", "format": "uuid"}}
]
_JSON_BODIES: Final = (
    ("/api/orders", "post", PlaceOrder),
    ("/api/admin/mural/{entry_id}", "patch", HideEntry),
    ("/api/webhooks/asaas", "post", AsaasWebhook),
)


def problem(description: str) -> dict[str, object]:
    return {
        "description": description,
        "content": {PROBLEM_MEDIA_TYPE: {"schema": {"$ref": "#/components/schemas/Problem"}}},
    }


def problems(*slugs: str) -> Responses:
    titles: dict[int, list[str]] = {}
    for slug in slugs:
        titles.setdefault(int(STATUS_BY_SLUG[slug]), []).append(TITLES[slug])
    return {status: problem(" / ".join(names)) for status, names in titles.items()}


def requires(scheme: str) -> dict[str, object]:
    return {"security": [{scheme: []}]}


def complete_openapi(app: FastAPI) -> None:
    schema = app.openapi()
    paths = cast("Paths", schema["paths"])
    components = cast("dict[str, JsonObject]", schema["components"])
    components["securitySchemes"] = _SECURITY_SCHEMES
    models = components["schemas"]
    models["Problem"] = _PROBLEM
    for path, method, model in _JSON_BODIES:
        body = cast("JsonObject", model.model_json_schema(ref_template="#/components/schemas/{model}"))
        models |= cast("JsonObject", body.pop("$defs", {}))
        models[model.__name__] = body
        reference = {"$ref": f"#/components/schemas/{model.__name__}"}
        paths[path][method]["requestBody"] = {"required": True, "content": {"application/json": {"schema": reference}}}
    # Na rota ele é opcional só para que a falta dele responda 400 com o nosso erro.
    paths["/api/orders"]["post"]["parameters"] = _IDEMPOTENCY_KEY
    _drop_default_validation_error(paths, models)


def _drop_default_validation_error(paths: Paths, models: JsonObject) -> None:
    """O FastAPI anuncia um formato de 422 que esta API nunca devolve."""
    for operations in paths.values():
        for operation in operations.values():
            responses = cast("JsonObject", operation["responses"])
            if "HTTPValidationError" in str(responses.get("422")):
                del responses["422"]
    for name in ("HTTPValidationError", "ValidationError"):
        _ = models.pop(name, None)
