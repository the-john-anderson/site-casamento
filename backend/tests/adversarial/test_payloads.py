"""Corpos hostis: gigantes, profundos, mentirosos, ambíguos e com preço adulterado."""

import gzip
import json
from decimal import Decimal
from typing import TYPE_CHECKING
from uuid import uuid4

import pytest

from app.domain.models import OrderId
from tests.adversarial.support import JSON, as_object, assert_problem, order_id_of, raw_request, submit
from tests.conftest import ADMIN_ASSERTION, post_order
from tests.factories import VALID_CPF, card_payment, pix_payload

if TYPE_CHECKING:
    import httpx

    from tests.conftest import World

pytestmark = pytest.mark.anyio

LIMIT = 32 * 1024


def _headers() -> dict[str, str]:
    return {"Idempotency-Key": str(uuid4()), "Content-Type": JSON}


def _raw_headers(*extra: tuple[bytes, bytes]) -> list[tuple[bytes, bytes]]:
    return [(b"content-type", JSON.encode()), (b"idempotency-key", str(uuid4()).encode()), *extra]


@pytest.mark.parametrize("path", ["/api/orders", "/api/webhooks/asaas", "/api/nada"])
async def test_oversized_bodies_are_refused_everywhere(client: httpx.AsyncClient, path: str) -> None:
    response = await client.post(path, content=b" " * (LIMIT + 1), headers=_headers())
    _ = assert_problem(response, 413, "payload-too-large")


@pytest.mark.parametrize(
    "declared", [b"99999999999", b"9" * 5000, b"-1", b"1e9", b"", b"0", b"\xb2", b"10, 10", b"0x10"]
)
async def test_the_declared_length_is_never_trusted(world: World, declared: bytes) -> None:
    headers = _raw_headers((b"content-length", declared))
    response = await raw_request(world.app, "/api/orders", headers=headers, chunks=[b"x" * 1024] * 40)
    assert response.status == 413
    assert b"payload-too-large" in response.body


async def test_a_huge_declared_length_with_a_small_body_does_not_crash(world: World) -> None:
    headers = _raw_headers((b"content-length", b"9" * 5000))
    response = await raw_request(world.app, "/api/orders", headers=headers, chunks=[b"{}"])
    assert response.status == 413


async def test_an_order_sent_byte_by_byte_still_works(world: World) -> None:
    body = json.dumps(pix_payload()).encode()
    chunks = [body[index : index + 1] for index in range(len(body))]
    response = await raw_request(world.app, "/api/orders", headers=_raw_headers(), chunks=chunks)
    assert response.status == 201


@pytest.mark.parametrize(
    "body",
    [
        b"[" * 16_000,
        b'{"a":' * 5_000 + b"1" + b"}" * 5_000,
        b'{"lines":' + b"[" * 10_000 + b"]" * 10_000 + b"}",
        b"",
        b"null",
        b"[]",
        b'"texto"',
        b"\xff\xfe{\x00}\x00",
        b"\xef\xbb\xbf{}",
        b'{"nickname":"\xc3\x28"}',
        b'{"nickname":"\\ud800"}',
        b"{'nickname': 'aspas simples'}",
        b"{} {}",
    ],
)
async def test_broken_json_is_a_plain_422(client: httpx.AsyncClient, body: bytes) -> None:
    response = await client.post("/api/orders", content=body, headers=_headers())
    _ = assert_problem(response, 422, "validation")


@pytest.mark.parametrize(
    "content_type",
    ["", "text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/jsonp"],
)
async def test_only_json_is_read(client: httpx.AsyncClient, world: World, content_type: str) -> None:
    headers = _headers() | {"Content-Type": content_type}
    response = await client.post("/api/orders", content=json.dumps(pix_payload()), headers=headers)
    _ = assert_problem(response, 422, "validation")
    hidden = await client.patch(
        f"/api/admin/mural/{uuid4()}",
        content=b'{"hidden":true}',
        headers={"Cf-Access-Jwt-Assertion": ADMIN_ASSERTION, "Content-Type": content_type},
    )
    _ = assert_problem(hidden, 422, "validation")
    assert world.gateway.charges == {}


async def test_compressed_bodies_are_not_expanded(client: httpx.AsyncClient) -> None:
    bomb = gzip.compress(b" " * 5_000_000 + json.dumps(pix_payload()).encode())
    assert len(bomb) < LIMIT
    response = await client.post("/api/orders", content=bomb, headers=_headers() | {"Content-Encoding": "gzip"})
    _ = assert_problem(response, 422, "validation")


async def test_a_duplicated_key_cannot_show_one_price_and_charge_another(
    client: httpx.AsyncClient, world: World
) -> None:
    body = json.dumps(pix_payload()).replace('"amount": "320.00"', '"amount": "5.00", "amount": "900.00"')
    response = await client.post("/api/orders", content=body, headers=_headers())
    assert response.status_code == 201
    order = await world.orders.get(order_id_of(response))
    assert order is not None
    assert as_object(response)["total"] == f"{order.total:.2f}" == "901.00"


@pytest.mark.parametrize(
    "amount",
    [
        "NaN",
        "Infinity",
        "-Infinity",
        "1e400",
        "320.00",
        "true",
        "null",
        "{}",
        '["320.00"]',
        *(
            json.dumps(text)
            for text in (
                "NaN",
                "Infinity",
                "-5.00",
                "-0.00",
                "0.00",
                "5e1",
                "+5.00",
                " 5.00",
                "5.00\n",
                "5.000",
                "5,00",
                "1.000.00",
                "\u0665.\u0660\u0660",
                "00000005.00",
                "5.00\u0000",
            )
        ),
    ],
)
async def test_absurd_amounts_are_refused(client: httpx.AsyncClient, world: World, amount: str) -> None:
    body = json.dumps(pix_payload()).replace('"amount": "320.00"', f'"amount": {amount}')
    response = await client.post("/api/orders", content=body, headers=_headers())
    problem = assert_problem(response, 422, "validation")
    assert "lines.0.amount" in str(problem.get("errors")) or "JSON" in str(problem.get("errors"))
    assert world.gateway.charges == {}


@pytest.mark.parametrize("extra", ["price", "percent", "name", "overkill", "discount"])
async def test_the_price_list_is_not_negotiable(client: httpx.AsyncClient, extra: str) -> None:
    line = {"item_id": "sofa-soneca", "amount": "320.00", extra: "0.01"}
    _ = assert_problem(await submit(client, lines=[line]), 422, "validation")


@pytest.mark.parametrize(
    "extra",
    [
        "total",
        "gifts_total",
        "immortal_total",
        "status",
        "id",
        "paid_at",
        "charge_state",
        "privacy_accepted_at",
        "anonymized_at",
    ],
)
async def test_server_side_fields_cannot_be_sent(client: httpx.AsyncClient, extra: str) -> None:
    _ = assert_problem(await submit(client, **{extra: "0.01"}), 422, "validation")


async def test_the_total_includes_the_immortal_upgrade(client: httpx.AsyncClient, world: World) -> None:
    lines = [{"item_id": "sofa-soneca", "amount": "0.01"}, {"item_id": "air-fryer", "amount": "0.02"}]
    created = await submit(client, lines=lines, immortal_tier="legendary")
    assert created.status_code == 201
    order = await world.orders.get(OrderId(order_id_of(created)))
    assert order is not None
    assert order.total == Decimal("100.03")
    _ = assert_problem(await submit(client, lines=lines), 422, "below-floor")


@pytest.mark.parametrize(
    "changes",
    [
        {"nickname": {"$ne": None}},
        {"nickname": ["a"]},
        {"message": 1},
        {"immortal_tier": "GOLD"},
        {"immortal_tier": None},
        {"lines": {"item_id": "sofa-soneca"}},
        {"lines": [{"item_id": "sofa-soneca", "amount": "320.00"}] * 2},
        {"lines": [{"item_id": f"item-{n}", "amount": "1.00"} for n in range(101)]},
        {"payer": None},
        {"payer": {"full_name": "A", "cpf": VALID_CPF, "email": "a@b.com\r\nBcc: x@y.com"}},
        {"payer": {"full_name": "A\u202e", "cpf": VALID_CPF, "email": "a@b.com"}},
        {"payer": {"full_name": "A", "cpf": int(VALID_CPF), "email": "a@b.com"}},
        {"payment": card_payment() | {"installments": "3"}},
        {"payment": card_payment() | {"installments": 0}},
        {"payment": card_payment() | {"installments": -3}},
        {"payment": card_payment() | {"installments": 10**30}},
        {"payment": card_payment() | {"method": "pix"}},
        {"payment": {"method": "pix", "installments": 3}},
    ],
)
async def test_type_confusion_is_refused(client: httpx.AsyncClient, world: World, changes: dict[str, object]) -> None:
    _ = assert_problem(await post_order(client, str(uuid4()), **changes), 422, "validation")
    assert world.gateway.charges == {}


@pytest.mark.parametrize("item_id", ["' OR 1=1 --", "../../etc/passwd", "SOFA-SONECA", "sofa-soneca\u0000", "🛋"])
async def test_item_ids_are_looked_up_not_interpreted(client: httpx.AsyncClient, item_id: str) -> None:
    response = await submit(client, lines=[{"item_id": item_id, "amount": "320.00"}])
    _ = assert_problem(response, 422, "unknown-item")
    assert item_id not in response.text


@pytest.mark.parametrize(
    "query",
    ["limit=0", "limit=51", "limit=-1", "limit=1e1", f"limit={'9' * 5000}", "before=x", "before=' OR 1=1", "limit="],
)
async def test_hostile_mural_queries(client: httpx.AsyncClient, query: str) -> None:
    _ = assert_problem(await client.get(f"/api/mural?{query}"), 422, "validation")


@pytest.mark.parametrize("key", ["", "x", "\xe3", "0" * 5000, "' OR 1=1 --", "00000000-0000-0000-0000-00000000000g"])
async def test_hostile_idempotency_keys(client: httpx.AsyncClient, key: str) -> None:
    headers = [(b"idempotency-key", key.encode("latin-1")), (b"content-type", JSON.encode())]
    response = await client.post("/api/orders", content=json.dumps(pix_payload()), headers=headers)
    _ = assert_problem(response, 400, "idempotency-key-missing")
