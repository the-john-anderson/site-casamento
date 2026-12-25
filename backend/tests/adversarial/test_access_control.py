"""Quem não tem a credencial não vê nada, nem descobre se o recurso existe."""

from typing import TYPE_CHECKING
from uuid import uuid4, uuid7

import pytest
from pydantic import TypeAdapter

from tests.adversarial.support import as_object, assert_problem, order_id_of, order_token_of, submit
from tests.conftest import ADMIN_ASSERTION, WEBHOOK_TOKEN
from tests.factories import PaymentEventFactory

if TYPE_CHECKING:
    import httpx

    from tests.conftest import World

pytestmark = pytest.mark.anyio

# Muda a cada requisição por definição; o resto do corpo não pode variar.
_VOLATILE = ("request_id", "trace_id", "instance")
_paths: TypeAdapter[dict[str, dict[str, object]]] = TypeAdapter(dict[str, dict[str, object]])


def _shape(response: httpx.Response) -> dict[str, object]:
    return {name: value for name, value in as_object(response).items() if name not in _VOLATILE}


@pytest.mark.parametrize("suffix", ["", "/events"])
async def test_orders_are_isolated_from_each_other(client: httpx.AsyncClient, world: World, suffix: str) -> None:
    mine, theirs = await submit(client), await submit(client)
    client.cookies.clear()
    # Com o pedido pago, o SSE de quem tem a credencial termina sozinho.
    assert await world.payment_events.handle(PaymentEventFactory.build(order_id=order_id_of(mine)))
    path = f"/api/orders/{order_id_of(mine)}{suffix}"
    missing = f"/api/orders/{uuid7()}{suffix}"
    refused = [
        await client.get(path),
        await client.get(path, headers={"Cookie": f"order_token={order_token_of(theirs)}"}),
        await client.get(path, headers={"Cookie": "order_token="}),
        await client.get(path, headers={"Cookie": f"order_token={'x' * 5000}"}),
        await client.get(path, headers={"Cookie": f"order_token={order_token_of(mine)}x"}),
        await client.get(path, headers={"Cookie": f"ORDER_TOKEN={order_token_of(mine)}"}),
        await client.get(path, params={"order_token": order_token_of(mine)}),
        await client.get(path, headers={"order-token": order_token_of(mine)}),
        await client.get(missing, headers={"Cookie": f"order_token={order_token_of(mine)}"}),
        await client.get(missing),
    ]
    for response in refused:
        _ = assert_problem(response, 404, "not-found")
        assert "set-cookie" not in response.headers
    assert all(_shape(response) == _shape(refused[0]) for response in refused)
    own = await client.get(path, headers={"Cookie": f"order_token={order_token_of(mine)}"})
    assert own.status_code == 200
    assert '"status":"paid"' in own.text


async def test_the_token_hash_is_not_a_credential(client: httpx.AsyncClient, world: World) -> None:
    order_id = order_id_of(await submit(client))
    client.cookies.clear()
    (stored,) = await world.orders.token_hashes(order_id)
    response = await client.get(f"/api/orders/{order_id}", headers={"Cookie": f"order_token={stored}"})
    _ = assert_problem(response, 404, "not-found")


async def test_replays_do_not_pile_up_credentials(client: httpx.AsyncClient, world: World) -> None:
    """Toda consulta ao pedido lê as credenciais dele: sem teto, um pedido só viraria uma leitura cara para sempre."""
    key = str(uuid4())
    answers = [await submit(client, key=key) for _ in range(25)]
    order_id = order_id_of(answers[0])
    assert len(await world.orders.token_hashes(order_id)) == 10
    client.cookies.clear()
    for answer, status in ((answers[0], 404), (answers[14], 404), (answers[15], 200), (answers[-1], 200)):
        cookie = {"Cookie": f"order_token={order_token_of(answer)}"}
        assert (await client.get(f"/api/orders/{order_id}", headers=cookie)).status_code == status


async def test_a_replay_with_other_data_gives_no_access(client: httpx.AsyncClient) -> None:
    key = str(uuid4())
    created = await submit(client, key=key)
    client.cookies.clear()
    conflict = await submit(client, key=key, message="Quero ver o pedido alheio")
    _ = assert_problem(conflict, 409, "idempotency-conflict")
    assert "set-cookie" not in conflict.headers
    assert str(order_id_of(created)) not in conflict.text


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Cf-Access-Jwt-Assertion": ""},
        {"Cf-Access-Jwt-Assertion": "lixo"},
        {"Cf-Access-Jwt-Assertion": f"{ADMIN_ASSERTION}x"},
        {"Authorization": f"Bearer {ADMIN_ASSERTION}"},
        {"Cookie": f"CF_Authorization={ADMIN_ASSERTION}"},
        {"Cf-Access-Authenticated-User-Email": "noivos@example.com"},
        {"X-Forwarded-User": "noivos@example.com"},
    ],
)
async def test_every_admin_route_checks_identity_first(
    client: httpx.AsyncClient, world: World, headers: dict[str, str]
) -> None:
    paths = _paths.validate_python(world.app.openapi()["paths"])
    documented = {
        (method.upper(), path)
        for path, operations in paths.items()
        if path.startswith("/api/admin")
        for method in operations
    }
    assert len(documented) >= 5
    for method, path in sorted(documented):
        # Parâmetros inválidos também dão 401: a validação não pode responder antes da identidade.
        valid_id = str(uuid4())
        for target in (
            path.replace("{entry_id}", valid_id).replace("{order_id}", valid_id),
            path.replace("{entry_id}", "x").replace("{order_id}", "x") + "?limit=-1&before=x",
        ):
            response = await client.request(method, target, headers=headers, content=b"{")
            _ = assert_problem(response, 401, "unauthorized")


@pytest.mark.parametrize(
    "path", ["/api/admin", "/api/admin/", "/api//admin/summary", "/api/admin/summary/", "/API/admin/summary"]
)
async def test_path_variants_do_not_reach_the_admin(client: httpx.AsyncClient, path: str) -> None:
    _ = assert_problem(await client.get(path), 404, "not-found")


@pytest.mark.parametrize("token", [None, "", WEBHOOK_TOKEN[:-1], WEBHOOK_TOKEN + "x", WEBHOOK_TOKEN.upper()])
async def test_webhook_refuses_before_reading_the_event(
    client: httpx.AsyncClient, world: World, token: str | None
) -> None:
    created = await submit(client)
    event = PaymentEventFactory.build(order_id=order_id_of(created))
    headers = {} if token is None else {"asaas-access-token": token}
    for body in (event.model_dump_json(), "lixo"):
        response = await client.post("/api/webhooks/asaas", content=body, headers=headers)
        _ = assert_problem(response, 401, "unauthorized")
    assert world.signals.notified == []
