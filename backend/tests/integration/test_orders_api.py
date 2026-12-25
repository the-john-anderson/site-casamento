import asyncio
import re
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

import pytest

from app.domain.errors import PaymentUnavailableError
from app.domain.models import PRIVACY_VERSION, Charge, ChargeState, Order, OrderId, OrderStatus, PlaceOrder
from app.infra.payments.mock import MockPaymentGateway
from tests.adversarial.support import as_object, assert_problem
from tests.conftest import World, post_order
from tests.factories import (
    AMBIGUOUS_CARD,
    DECLINED_CARD,
    VALID_CARD,
    VALID_CPF,
    WITHOUT_MESSAGE,
    Json,
    card_payment,
    pix_payload,
)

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
        (WITHOUT_MESSAGE | {"lines": [{"item_id": "air-fryer", "amount": "4.99"}]}, 422, "below-floor"),
        ({"lines": [{"item_id": "air-fryer", "amount": "50000.01"}]}, 422, "above-limit"),
        ({"message": "vem em site.com"}, 422, "message-rejected"),
        ({"message": None, "immortal_tier": "common"}, 422, "immortal-needs-message"),
        ({"message": None, "immortal_tier": "gold"}, 422, "immortal-needs-message"),
        ({"message": None, "immortal_tier": "legendary"}, 422, "immortal-needs-message"),
        ({"immortal_tier": "none", "message": "oi", "nickname": None}, 422, "validation"),
        ({"immortal_tier": "none", "message": None, "nickname": "Tia"}, 422, "validation"),
        ({"immortal_tier": "none", "message": "http://golpe.com", "nickname": None}, 422, "validation"),
        ({"nickname": "@golpe.com"}, 422, "message-rejected"),
        ({"privacy_version": "2020-01-01"}, 422, "privacy-outdated"),
        ({"privacy_version": None}, 422, "validation"),
        ({"privacy_version": ""}, 422, "validation"),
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


@pytest.mark.parametrize(
    ("tier", "extra", "total"),
    [
        ("none", "0.00", "320.00"),
        ("common", "1.00", "321.00"),
        ("gold", "50.00", "370.00"),
        ("legendary", "100.00", "420.00"),
    ],
)
async def test_the_message_adds_the_price_of_the_catalog(
    client: httpx.AsyncClient, tier: str, extra: str, total: str
) -> None:
    changes = WITHOUT_MESSAGE if tier == "none" else {"immortal_tier": tier}
    order = as_object(await post_order(client, str(uuid4()), **changes))
    assert (order["immortal_tier"], order["gifts_total"]) == (tier, "320.00")
    assert (order["immortal_total"], order["total"]) == (extra, total)


async def test_the_floor_is_on_the_whole_order(client: httpx.AsyncClient) -> None:
    """R$ 4,00 em presentes mais R$ 1,00 de recado chegam aos R$ 5,00 que o Asaas cobra."""
    enough = await post_order(client, str(uuid4()), lines=[{"item_id": "air-fryer", "amount": "4.00"}])
    assert enough.status_code == 201, enough.text
    short = await post_order(client, str(uuid4()), lines=[{"item_id": "air-fryer", "amount": "3.99"}])
    _ = assert_problem(short, 422, "below-floor")


async def test_the_version_of_the_terms_is_required(client: httpx.AsyncClient) -> None:
    body = {field: value for field, value in pix_payload().items() if field != "privacy_version"}
    refused = await client.post("/api/orders", json=body, headers={"Idempotency-Key": str(uuid4())})
    problem = assert_problem(refused, 422, "validation")
    assert problem["errors"] == [{"field": "privacy_version", "message": "Campo obrigatório."}]


async def test_optional_message_and_nickname_tiers(client: httpx.AsyncClient, world: World) -> None:
    without = await post_order(client, str(uuid4()), **WITHOUT_MESSAGE)
    assert without.status_code == 201, without.text
    assert '"total":"320.00"' in without.text
    assert '"immortal_total":"0.00"' in without.text
    stored_without = await world.orders.get(_order_id(without))
    assert stored_without is not None
    assert (stored_without.nickname, stored_without.message) == (None, None)
    assert stored_without.privacy_version == PRIVACY_VERSION
    assert stored_without.privacy_accepted_at is not None
    assert stored_without.privacy_accepted_at.tzinfo is not None

    for nickname in (None, "", "   "):
        created = await post_order(client, str(uuid4()), nickname=nickname)
        assert created.status_code == 201, created.text
        assert '"total":"321.00"' in created.text
        assert '"immortal_total":"1.00"' in created.text
        stored = await world.orders.get(_order_id(created))
        assert stored is not None
        assert stored.nickname is None
        assert stored.message == "Felicidades!"

    none_with_both = await post_order(client, str(uuid4()), immortal_tier="none", message="oi", nickname="Tia")
    assert none_with_both.status_code == 422
    assert '"field":"message"' in none_with_both.text
    assert '"field":"nickname"' in none_with_both.text


async def test_privacy_version_mismatch_never_charges_but_keeps_existing_retry_safe(
    client: httpx.AsyncClient, world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    refused = await post_order(client, str(uuid4()), privacy_version="2020-01-01")
    assert refused.status_code == 422
    assert '"type":"urn:pokemart:error:privacy-outdated"' in refused.text
    assert "Recarregue" in refused.text
    assert world.gateway.charges == {}

    # Pedido já cobrado na versão anterior ainda pode ser retomado pela mesma chave sem cobrar de novo.
    key = str(uuid4())
    created = await post_order(client, key)
    assert created.status_code == 201
    monkeypatch.setattr("app.application.checkout.PRIVACY_VERSION", "2099-01-01")
    replayed = await post_order(client, key)
    # A página recarregada preenche sozinha a versão nova: para o convidado, ainda é o mesmo envio.
    reloaded = await post_order(client, key, privacy_version="2099-01-01")
    for repeated in (replayed, reloaded):
        assert repeated.status_code == 201, repeated.text
        assert _order_id(repeated) == _order_id(created)
    assert len(world.gateway.charges) == 1
    stored = await world.orders.get(_order_id(created))
    assert stored is not None
    assert stored.privacy_version == PRIVACY_VERSION
    fresh = await post_order(client, str(uuid4()))
    assert fresh.status_code == 422
    assert '"type":"urn:pokemart:error:privacy-outdated"' in fresh.text


async def test_idempotency_covers_new_fields(client: httpx.AsyncClient, world: World) -> None:
    key = str(uuid4())
    body: dict[str, object] = {"immortal_tier": "common", "nickname": None}
    created = await post_order(client, key, **body)
    assert created.status_code == 201
    for changed in (
        body | {"immortal_tier": "gold"},
        body | {"nickname": "Outro"},
        body | {"message": "Outro recado"},
        WITHOUT_MESSAGE,
    ):
        conflict = await post_order(client, key, **changed)
        assert conflict.status_code == 409
        assert '"type":"urn:pokemart:error:idempotency-conflict"' in conflict.text
    assert _order_id(await post_order(client, key, **body)) == _order_id(created)
    assert len(world.gateway.charges) == 1


async def test_card_secrets_and_cpf_stay_out_of_the_stored_signature(client: httpx.AsyncClient, world: World) -> None:
    """Se um deles entrasse na conta, corrigi-lo mudaria a assinatura gravada, e a repetição daria 409."""
    key = str(uuid4())
    payment = card_payment()
    card: Json = {
        "holder_name": "MARIA DA SILVA",
        "number": VALID_CARD,
        "expiry_month": "05",
        "expiry_year": "2090",
        "cvv": "123",
    }
    created = await post_order(client, key, payment=payment)
    assert created.status_code == 201
    same_order: tuple[Json, ...] = (
        {"payment": payment | {"card": card | {"cvv": "999"}}},
        {"payment": payment | {"card": card | {"expiry_month": "06", "expiry_year": "2091"}}},
        {"payment": payment | {"card": card | {"holder_name": "M SILVA"}}},
        {"payment": payment | {"card": card | {"number": "4242424200041111"}}},
        {"payment": payment | {"billing": {"postal_code": "20040002", "address_number": "9", "phone": "21988887777"}}},
        {
            "payment": payment,
            "payer": {"full_name": "Maria da Silva", "cpf": "11144477735", "email": "maria@example.com"},
        },
    )
    for body in same_order:
        repeated = await post_order(client, key, **body)
        assert repeated.status_code == 201, repeated.text
        assert _order_id(repeated) == _order_id(created)
    another_card = await post_order(client, key, payment=card_payment("5555555555554444"))
    assert another_card.status_code == 409
    assert len(world.gateway.charges) == 1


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
