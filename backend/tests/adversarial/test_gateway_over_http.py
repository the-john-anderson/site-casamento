"""Asaas e Resend quebrando de verdade, vistos por quem está comprando: uma cobrança no máximo, sempre."""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import uuid4

import httpx
import pytest
import time_machine
from pydantic import SecretStr

from app.application.email_worker import MAX_AGE, EmailOutboxWorker
from app.infra.email.composer import ThemedEmailComposer
from app.infra.email.services import ResendEmailService
from tests.access_tokens import access_token
from tests.adversarial.production import QR_CODE, Production, running_production
from tests.adversarial.support import as_object, assert_problem, order_id_of, place
from tests.factories import PaymentEventFactory, card_payment
from tests.fake_http import FakeHttp, Reply, errors, reply

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator
    from pathlib import Path

    from app.infra.db.outbox import SqliteEmailOutbox
    from tests.conftest import World

pytestmark = pytest.mark.anyio


@pytest.fixture
async def shop(tmp_path: Path) -> AsyncGenerator[Production]:
    async with running_production(tmp_path) as running:
        yield running


@pytest.mark.parametrize(
    ("answer", "status", "charges"),
    [
        # Sem saber se houve cobrança, nunca se tenta de novo.
        (httpx.ReadTimeout("demorou"), 201, 1),
        (httpx.RemoteProtocolError("caiu no meio"), 201, 1),
        (httpx.Response(200, text="não é JSON"), 201, 1),
        (httpx.Response(200, content=b"[" * 200_000), 201, 1),
        (httpx.Response(200, content=b'{"id": "\xff"}'), 201, 1),
        (reply(200, []), 201, 1),
        (reply(200, {"id": None}), 201, 1),
        (reply(200, {"id": "x" * 201}), 201, 1),
        (reply(500), 503, 1),
        (httpx.Response(502, text="<html>"), 503, 1),
        (httpx.Response(302, headers={"Location": "https://golpe.example/"}), 503, 1),
        # Nada foi cobrado: a mesma chave pode tentar outra vez.
        (httpx.ConnectError("sem rede"), 503, 3),
        (reply(401), 503, 3),
        (reply(403), 503, 3),
        (reply(429), 503, 3),
        (errors("invalid_value"), 503, 3),
        (errors("invalid_creditCard"), 402, 1),
    ],
)
async def test_a_broken_charge_never_becomes_two(
    shop: Production, answer: httpx.Response | Exception, status: int, charges: int
) -> None:
    shop.network.answers["payments"] = answer
    key = str(uuid4())
    responses = [await shop.order(key=key, payment=card_payment()) for _ in range(3)]
    assert responses[0].status_code == status
    assert shop.charges() == charges
    for response in responses:
        assert response.status_code < 500 or response.status_code == 503
        assert response.headers["content-type"].startswith("application/")
        assert "golpe" not in response.text
    assert {request.url.host for request in shop.network.requests} == {"api.asaas.com"}


async def test_a_lost_answer_is_recovered_by_reference(shop: Production) -> None:
    shop.network.answers["payments"] = httpx.ReadTimeout("demorou")
    key = str(uuid4())
    first = await shop.order(key=key)
    assert as_object(first)["pix"] is None
    shop.network.answers["search"] = reply(200, {"data": [{"id": "pay_1"}]})
    second = await shop.order(key=key)
    assert order_id_of(second) == order_id_of(first)
    assert '"copy_paste":"00020126"' in second.text
    assert shop.charges() == 1
    (search,) = shop.network.sent("search")
    assert search.url.params["externalReference"] == str(order_id_of(first))


async def test_the_webhook_pays_an_order_the_api_never_answered(shop: Production) -> None:
    shop.network.answers["payments"] = httpx.ReadTimeout("demorou")
    key = str(uuid4())
    created = await shop.order(key=key, payment=card_payment())
    order_id = order_id_of(created)
    assert (await shop.webhook("PAYMENT_CONFIRMED", order_id)).status_code == 200
    assert as_object(await shop.order(key=key, payment=card_payment()))["status"] == "paid"
    assert shop.charges() == 1


@pytest.mark.parametrize(
    "qr_code",
    [
        reply(500),
        reply(200, QR_CODE | {"expirationDate": "9999-12-31 23:59:59"}),
        reply(200, QR_CODE | {"expirationDate": "amanhã"}),
        reply(200, QR_CODE | {"encodedImage": ""}),
        reply(200, QR_CODE | {"payload": None}),
        httpx.ReadTimeout("demorou"),
    ],
)
async def test_a_bad_qr_code_does_not_lose_the_charge(shop: Production, qr_code: httpx.Response | Exception) -> None:
    shop.network.answers["qr_code"] = qr_code
    key = str(uuid4())
    created = await shop.order(key=key)
    assert created.status_code == 201
    assert as_object(created)["pix"] is None
    shop.network.answers["qr_code"] = reply(200, QR_CODE)
    shop.network.answers["search"] = reply(200, {"data": [{"id": "pay_1"}]})
    assert '"copy_paste":"00020126"' in (await shop.order(key=key)).text
    assert shop.charges() == 1


@pytest.mark.parametrize("lost", ["payments", "qr_code"])
async def test_following_the_order_brings_the_missing_qr_code(shop: Production, lost: str) -> None:
    """Quem só acompanha o pedido, sem repetir a compra, também recebe o QR Code."""
    shop.network.answers[lost] = httpx.ReadTimeout("demorou")
    created = await shop.order()
    assert as_object(created)["pix"] is None
    shop.network.answers["qr_code"] = reply(200, QR_CODE)
    shop.network.answers["search"] = reply(200, {"data": [{"id": "pay_1"}]})
    path = f"/api/orders/{order_id_of(created)}"
    async with asyncio.timeout(5):
        while '"copy_paste":"00020126"' not in (followed := await shop.client.get(path)).text:
            assert followed.status_code == 200
            await asyncio.sleep(0.01)
    assert shop.charges() == 1
    (search,) = shop.network.sent("search")
    assert search.url.params["externalReference"] == str(order_id_of(created))


@pytest.mark.parametrize("value", ["319.99", "320.01", "0", "-320.00", "3.2e999999", "null"])
async def test_a_webhook_with_another_value_does_not_pay(shop: Production, value: str) -> None:
    order_id = order_id_of(await shop.order())
    answer = await shop.webhook("PAYMENT_RECEIVED", order_id, value=value)
    # Um número que nem cabe é recusado na leitura; os outros são registrados sem efeito.
    assert answer.status_code == (422 if "e" in value else 200)
    summary = await shop.client.get("/api/admin/summary", headers={"Cf-Access-Jwt-Assertion": access_token()})
    assert '"paid_orders":0,"pending_orders":1' in summary.text


async def test_an_expired_customer_step_never_charges(shop: Production) -> None:
    for answer in (httpx.ReadTimeout("demorou"), reply(500), reply(200, {}), reply(401)):
        shop.network.answers["customers"] = answer
        _ = assert_problem(await shop.order(), 503, "payment-unavailable")
    shop.network.answers["customers"] = errors("invalid_cpfCnpj")
    _ = assert_problem(await shop.order(), 402, "payment-declined")
    assert shop.charges() == 0


def _worker(world: World, api: FakeHttp) -> EmailOutboxWorker:
    service = ResendEmailService(client=api.client(), api_key=SecretStr("re_chave"), sender="a@example.com")
    composer = ThemedEmailComposer(couple_emails=("john@example.com",))
    return EmailOutboxWorker(
        outbox=world.outbox, orders=world.orders, composer=composer, service=service, order_locks=world.order_locks
    )


async def _make_due(world: World) -> None:
    async with world.database.transaction() as connection:
        past = (datetime.now(UTC) - timedelta(minutes=1)).isoformat(timespec="microseconds")
        _ = await connection.execute("UPDATE email_outbox SET next_attempt_at = :past", {"past": past})


async def _pending(outbox: SqliteEmailOutbox) -> int:
    return len(await outbox.due_emails(now=datetime.now(UTC) + timedelta(days=30), limit=10))


async def test_resend_retries_repeat_the_same_message(world: World) -> None:
    order = await place(world)
    _ = await world.payment_events.handle(PaymentEventFactory.build(order_id=order.id))
    trouble: list[Reply] = [httpx.ReadTimeout("demorou"), reply(500), reply(429), reply(200, {"id": "x"})]
    api = FakeHttp({"POST /emails": trouble})
    worker = _worker(world, api)
    while await _pending(world.outbox):
        await _make_due(world)
        assert await worker.process_due() > 0
        assert len(api.requests) <= 10
    by_key: dict[str, set[bytes]] = {}
    for request in api.requests:
        by_key.setdefault(request.headers["idempotency-key"], set()).add(request.content)
    # O Resend descarta repetições pela chave, desde que o corpo seja o mesmo.
    assert len(by_key) == 2
    assert all(len(bodies) == 1 for bodies in by_key.values())
    assert len(api.requests) == 5


@pytest.mark.parametrize("status", [401, 403, 429, 503])
async def test_resend_gives_up_only_by_age(world: World, status: int) -> None:
    order = await place(world)
    _ = await world.payment_events.handle(PaymentEventFactory.build(order_id=order.id))
    api = FakeHttp({"POST /emails": [reply(status)]})
    worker = _worker(world, api)
    start = datetime.now(UTC)
    margin = timedelta(hours=1)
    for age in (margin, MAX_AGE - margin, MAX_AGE + margin):
        assert await _pending(world.outbox) == 2
        with time_machine.travel(start + age, tick=False):
            assert await worker.process_due() == 2
    assert await _pending(world.outbox) == 0
    assert len(api.requests) == 6
