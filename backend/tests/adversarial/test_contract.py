"""O contrato publicado (OpenAPI) contra o servidor de verdade: requisições válidas e inválidas geradas pelo esquema."""

from typing import TYPE_CHECKING, Final, Protocol, cast
from uuid import uuid4

import pytest
import schemathesis
from hypothesis import given
from hypothesis import strategies as st
from pydantic import SecretStr
from schemathesis import GenerationMode

from app.api.application import create_app
from app.composition import build_services
from app.domain.models import ImmortalTier
from app.infra.config import Settings
from tests.factories import WITHOUT_MESSAGE, card_payment, pix_payload
from tests.live_server import live_server

if TYPE_CHECKING:
    from collections.abc import Generator, Iterable, Mapping

    from hypothesis.strategies import SearchStrategy

WEBHOOK_TOKEN: Final = "token-do-contrato-com-mais-de-32-caracteres"
PLACE_ORDER: Final = "POST /api/orders"
WITHOUT_INPUT: Final = ("GET /api/health", "GET /api/ready", "GET /api/catalog", "GET /api/admin/summary")
WITH_INPUT: Final = (
    "GET /api/mural",
    "GET /api/orders/{order_id}",
    "GET /api/orders/{order_id}/events",
    "GET /api/admin/orders",
    "DELETE /api/admin/orders/{order_id}/personal-data",
    "GET /api/admin/mural",
    "PATCH /api/admin/mural/{entry_id}",
    PLACE_ORDER,
    "POST /api/webhooks/asaas",
    "POST /api/dev/orders/{order_id}/confirm",
)
PAYMENTS: Final[tuple[object, ...]] = ({"method": "pix"}, card_payment(), card_payment(installments=2))
AMOUNTS: Final = st.decimals(min_value=50, max_value=3200, places=2, allow_nan=False).map(str)


# Só o que usamos do Schemathesis, que publica estes tipos como genéricos sem parâmetro.
class Answer(Protocol):
    status_code: int
    headers: Mapping[str, list[str]]


class Case(Protocol):
    path: str

    def call_and_validate(self, *, headers: dict[str, str], timeout: int) -> Answer: ...


class CaseMaker(Protocol):
    def __call__(self, *, headers: dict[str, str], body: object, media_type: str) -> Case: ...


type GeneratedCase = Case


class Operation(Protocol):
    label: str
    Case: CaseMaker

    def as_strategy(self, generation_mode: GenerationMode) -> SearchStrategy[GeneratedCase]: ...


class Loaded(Protocol):
    def ok(self) -> Operation: ...


class Contract(Protocol):
    def get_all_operations(self) -> Iterable[Loaded]: ...


@pytest.fixture(scope="module")
def operations(tmp_path_factory: pytest.TempPathFactory) -> Generator[dict[str, Operation]]:
    settings = Settings(
        database_path=tmp_path_factory.mktemp("contrato") / "pokemart.db",
        asaas_webhook_token=SecretStr(WEBHOOK_TOKEN),
        rate_limit_orders=10**6,
        rate_limit_requests=10**6,
        sse_max_seconds=0.05,
    )
    with live_server(create_app(build_services(settings))) as (host, port):
        schema = schemathesis.openapi.from_url(f"http://{host}:{port}/api/openapi.json")
        # As credenciais vão por fora: aqui se ataca o que vem depois delas, e o login de desenvolvimento aceita todos.
        # Os tokens falsos ficam em test_admin_tokens. O que cada rota aceita é conferido em test_valid_requests.
        schema.config.generation.update(with_security_parameters=False)
        schema.config.checks.update(excluded_check_names=["ignored_auth", "positive_data_acceptance"])
        loaded = [result.ok() for result in cast("Contract", cast("object", schema)).get_all_operations()]
        yield {operation.label: operation for operation in loaded}


def _send(case: Case) -> int:
    """Confere status, tipo, cabeçalhos e corpo com o contrato, e que nada inválido foi aceito."""
    headers = {"asaas-access-token": WEBHOOK_TOKEN} if "webhooks" in case.path else {}
    response = case.call_and_validate(headers=headers, timeout=10)
    if response.status_code >= 400:
        assert response.headers["content-type"] == ["application/problem+json"]
    return response.status_code


def test_every_operation_is_attacked(operations: dict[str, Operation]) -> None:
    assert set(operations) == {*WITHOUT_INPUT, *WITH_INPUT}


@pytest.mark.parametrize("label", [*WITHOUT_INPUT, *WITH_INPUT])
def test_valid_requests(operations: dict[str, Operation], label: str) -> None:
    # Um CPF ou item sorteado segue o esquema e ainda assim é recusado; os pedidos aceitos têm teste próprio.
    refusals = {422} if label == PLACE_ORDER else {404}

    @given(case=operations[label].as_strategy(generation_mode=GenerationMode.POSITIVE))
    def attack(case: Case) -> None:
        status = _send(case)
        assert status < 400 or status in refusals

    attack()


def test_accepted_orders_answer_as_published(operations: dict[str, Operation]) -> None:
    make_case = operations[PLACE_ORDER].Case

    @given(
        amount=AMOUNTS,
        payment=st.sampled_from(PAYMENTS),
        tier=st.sampled_from(ImmortalTier),
        nickname=st.sampled_from(["Tia do Pavê", None]),
    )
    def buy(amount: str, payment: object, tier: ImmortalTier, nickname: str | None) -> None:
        lines = [{"item_id": "sofa-soneca", "amount": amount}]
        mural = WITHOUT_MESSAGE if tier is ImmortalTier.NONE else {"immortal_tier": tier, "nickname": nickname}
        body = pix_payload(lines=lines, payment=payment, **mural)
        headers = {"Idempotency-Key": str(uuid4())}
        assert _send(make_case(headers=headers, body=body, media_type="application/json")) == 201

    buy()


@pytest.mark.parametrize("label", WITH_INPUT)
def test_invalid_requests(operations: dict[str, Operation], label: str) -> None:
    @given(case=operations[label].as_strategy(generation_mode=GenerationMode.NEGATIVE))
    def attack(case: Case) -> None:
        assert _send(case) < 500

    attack()
