import asyncio
import re
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

import pytest

from app.domain.errors import PaymentUnavailableError
from app.domain.models import Charge, ChargeState, Order, OrderId, OrderStatus, PlaceOrder
from app.infra.payments.mock import MockPaymentGateway
from tests.conftest import World, post_order
from tests.factories import AMBIGUOUS_CARD, DECLINED_CARD, VALID_CARD, VALID_CPF, card_payment, pix_payload

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator

    import httpx

pytestmark = pytest.mark.anyio


def _order_id(response: httpx.Response) -> OrderId:
    match = re.search(r'"id":"([0-9a-f-]{36})"', response.text)
    assert match
    return OrderId(UUID(match[1]))


async def test_pix_order_can_be_followed_only_with_the_cookie(client: httpx.AsyncClient) -> None:
    created = await post_order(client, str(uuid4()), immortal_tier="gold")
    assert created.status_code == 201, created.text
    cookie = created.headers["set-cookie"]
    path = f"/api/orders/{_order_id(created)}"
    assert "HttpOnly" in cookie
    assert "SameSite=strict" in cookie
    assert f"Path={path}" in cookie
    assert '"total":"370.00"' in created.text
    assert '"qr_code_base64":"iVBOR' in created.text
    assert created.headers["x-request-id"]
    assert created.headers["cache-control"] == "no-store"
    followed = await client.get(path)
    assert followed.json() == created.json()
    client.cookies.clear()
    assert (await client.get(path)).status_code == 404
    wrong = await client.get(path, headers={"Cookie": "order_token=errado"})
    assert wrong.status_code == 404


async def test_same_key_never_charges_twice(client: httpx.AsyncClient, world: World) -> None:
    key = str(uuid4())
    responses = await asyncio.gather(*(post_order(client, key, payment=card_payment()) for _ in range(5)))
    assert {response.status_code for response in responses} == {201}
    assert len({_order_id(response) for response in responses}) == 1
    assert len(world.gateway.charges) == 1
    conflict = await post_order(client, key, nickname="Outra pessoa", payment=card_payment())
    assert conflict.status_code == 409
    assert conflict.headers["content-type"] == "application/problem+json"
    assert '"type":"urn:pokemart:error:idempotency-conflict"' in conflict.text


async def test_every_replay_gets_a_working_cookie(client: httpx.AsyncClient) -> None:
    key = str(uuid4())
    first, second = await post_order(client, key), await post_order(client, key)
    path = f"/api/orders/{_order_id(first)}"
    client.cookies.clear()
    for response in (first, second):
        token = response.headers["set-cookie"].partition(";")[0]
        assert (await client.get(path, headers={"Cookie": token})).status_code == 200


async def test_declined_card(client: httpx.AsyncClient, world: World) -> None:
    key = str(uuid4())
    for _ in range(2):
        response = await post_order(client, key, payment=card_payment(DECLINED_CARD))
        assert response.status_code == 402
        assert '"type":"urn:pokemart:error:payment-declined"' in response.text
    assert world.gateway.charges == {}


async def test_ambiguous_timeout_is_reconciled_without_a_new_charge(client: httpx.AsyncClient, world: World) -> None:
    key = str(uuid4())
    first = await post_order(client, key, payment=card_payment(AMBIGUOUS_CARD))
    assert first.status_code == 201
    assert '"status":"pending"' in first.text
    order_id = _order_id(first)
    before = await world.orders.get(order_id)
    assert before is not None
    assert before.charge_state is ChargeState.AMBIGUOUS
    charge = world.gateway.charges[order_id]
    second = await post_order(client, key, payment=card_payment(AMBIGUOUS_CARD))
    assert _order_id(second) == order_id
    assert world.gateway.charges == {order_id: charge}
    after = await world.orders.get(order_id)
    assert after is not None
    assert after.charge_state is ChargeState.CREATED
    assert after.gateway_payment_id == charge.payment_id


@pytest.mark.parametrize(("charge_possible", "charges"), [(False, 1), (True, 0)])
async def test_unavailable_gateway_is_charged_again_only_when_safe(
    client: httpx.AsyncClient, world: World, monkeypatch: pytest.MonkeyPatch, *, charge_possible: bool, charges: int
) -> None:
    async def fail(self: MockPaymentGateway, order: Order, command: PlaceOrder, *, client_ip: str) -> Charge:
        del self, order, command, client_ip
        raise PaymentUnavailableError(charge_possible=charge_possible)

    key = str(uuid4())
    with monkeypatch.context() as patch:
        patch.setattr(MockPaymentGateway, "create_charge", fail)
        assert (await post_order(client, key)).status_code == 503
    assert (await post_order(client, key)).status_code == 201
    assert len(world.gateway.charges) == charges


async def test_interrupted_charge_is_never_repeated(client: httpx.AsyncClient, world: World) -> None:
    key = str(uuid4())
    order_id = _order_id(await post_order(client, key))
    await world.orders.set_charge_state(order_id, ChargeState.IN_FLIGHT)
    world.gateway.charges.clear()
    assert (await post_order(client, key)).status_code == 201
    assert world.gateway.charges == {}
    order = await world.orders.get(order_id)
    assert order is not None
    assert order.charge_state is ChargeState.AMBIGUOUS


@pytest.mark.parametrize(
    ("changes", "status", "slug"),
    [
        ({"lines": [{"item_id": "nada", "amount": "50.00"}]}, 422, "unknown-item"),
        ({"lines": [{"item_id": "air-fryer", "amount": "4.99"}]}, 422, "below-floor"),
        ({"lines": [{"item_id": "air-fryer", "amount": "50000.01"}]}, 422, "above-limit"),
        ({"message": "vem em site.com"}, 422, "message-rejected"),
        ({"message": None, "immortal_tier": "gold"}, 422, "immortal-needs-message"),
        ({"payment": card_payment("378282246310005", installments=13)}, 422, "installments-invalid"),
        ({"payment": card_payment("378282246310005", installments=21)}, 422, "installments-invalid"),
        ({"lines": [{"item_id": "air-fryer", "amount": 50}]}, 422, "validation"),
        ({"extra": 1}, 422, "validation"),
        ({"payment": {"method": "boleto"}}, 422, "validation"),
        ({"lines": []}, 422, "validation"),
    ],
)
async def test_refused_orders(
    client: httpx.AsyncClient, world: World, changes: dict[str, object], status: int, slug: str
) -> None:
    response = await post_order(client, str(uuid4()), **changes)
    assert response.status_code == status, response.text
    assert f'"type":"urn:pokemart:error:{slug}"' in response.text
    assert world.gateway.charges == {}


async def test_validation_errors_name_the_field_and_hide_the_value(client: httpx.AsyncClient) -> None:
    payment = card_payment("4111111111111112")
    payer = {"full_name": "Maria", "cpf": "52998224724", "email": "x", VALID_CPF: "chave estranha"}
    response = await post_order(client, str(uuid4()), payment=payment, payer=payer)
    assert response.status_code == 422
    for field in ("payment.card.number", "payer.cpf", "payer.email", "payer"):
        assert f'"field":"{field}"' in response.text
    for secret in ("4111111111111112", "52998224724", VALID_CPF):
        assert secret not in response.text


async def test_request_envelope_rules(client: httpx.AsyncClient) -> None:
    for headers in ({}, {"Idempotency-Key": "nao-e-uuid"}):
        response = await client.post("/api/orders", json=pix_payload(), headers=headers)
        assert response.status_code == 400
    key = {"Idempotency-Key": str(uuid4())}
    assert (await client.post("/api/orders", content=b"{}", headers=key)).status_code == 422
    json_headers = key | {"Content-Type": "application/json"}
    assert (await client.post("/api/orders", content=b"{", headers=json_headers)).status_code == 422
    assert (await client.post("/api/orders", content=b"x" * 40_000, headers=json_headers)).status_code == 413


async def test_streamed_body_is_counted(client: httpx.AsyncClient) -> None:
    async def chunks() -> AsyncGenerator[bytes]:
        for _ in range(40):
            yield b"x" * 1024

    response = await client.post("/api/orders", content=chunks(), headers={"Content-Type": "application/json"})
    assert response.status_code == 413
    assert '"type":"urn:pokemart:error:payload-too-large"' in response.text


async def test_nothing_sensitive_reaches_the_database(client: httpx.AsyncClient, world: World) -> None:
    assert (await post_order(client, str(uuid4()), payment=card_payment())).status_code == 201
    async with world.database.read() as connection:
        dump = "\n".join([line async for line in connection.iterdump()])
    assert "maria@example.com" in dump
    for secret in (VALID_CPF, VALID_CARD, "MARIA DA SILVA"):
        assert secret not in dump


async def test_dev_confirmation_pays_the_order(client: httpx.AsyncClient) -> None:
    created = await post_order(client, str(uuid4()), payment=card_payment(installments=3))
    order_id = _order_id(created)
    assert (await client.post(f"/api/dev/orders/{order_id}/confirm")).status_code == 204
    followed = await client.get(f"/api/orders/{order_id}")
    assert f'"status":"{OrderStatus.PAID.value}"' in followed.text
    assert '"pix":null' in followed.text
    assert (await client.post(f"/api/dev/orders/{uuid4()}/confirm")).status_code == 404
