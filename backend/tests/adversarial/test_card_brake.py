"""Freio geral de cartões recusados: segura o teste de cartão roubado sem parar o Pix nem os pedidos já feitos."""

import asyncio
from dataclasses import dataclass
from typing import TYPE_CHECKING, Final
from uuid import uuid4

import httpx
import pytest

from app.domain.errors import PaymentAmbiguousError, PaymentDeclinedError, PaymentUnavailableError
from app.infra.security.rate_limit import SlidingWindowCardBrake
from tests.adversarial.production import Production, running_production
from tests.adversarial.support import ScriptedGateway, as_object, assert_problem, order_id_of, submit
from tests.conftest import build_world
from tests.factories import DECLINED_CARD, card_payment, pix_payload
from tests.fake_clock import FakeClock
from tests.fake_http import errors, reply

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator
    from pathlib import Path

    from app.domain.models import Catalog, Order, PaymentCapabilities
    from app.infra.db.database import Database

pytestmark = pytest.mark.anyio

LIMIT: Final = 3
WINDOW: Final = 600


@dataclass(frozen=True)
class Shop:
    client: httpx.AsyncClient
    gateway: ScriptedGateway
    clock: FakeClock

    async def decline_cards(self, times: int) -> None:
        for _ in range(times):
            refused = await submit(self.client, payment=card_payment(DECLINED_CARD))
            _ = assert_problem(refused, 402, "payment-declined")


@pytest.fixture
async def shop(database: Database, catalog: Catalog, capabilities: PaymentCapabilities) -> AsyncGenerator[Shop]:
    gateway, clock = ScriptedGateway(capabilities), FakeClock()
    brake = SlidingWindowCardBrake(limit=LIMIT, window_seconds=WINDOW, clock=clock)
    world = build_world(database, catalog, gateway, card_brake=brake)
    transport = httpx.ASGITransport(app=world.app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield Shop(client, gateway, clock)


async def test_too_many_declines_pause_the_card_and_point_to_pix(shop: Shop, caplog: pytest.LogCaptureFixture) -> None:
    await shop.decline_cards(LIMIT)
    key = str(uuid4())
    for _ in range(2):
        blocked = await submit(shop.client, key=key, payment=card_payment())
        problem = assert_problem(blocked, 429, "rate-limited")
        assert "Pix" in str(problem["detail"])
        assert problem["not_charged"] is True
        assert blocked.headers["retry-after"] == str(WINDOW)
    assert len(shop.gateway.attempts) == LIMIT
    assert (await submit(shop.client)).status_code == 201
    assert [record.message for record in caplog.records].count("card_brake_tripped") == 1
    # Nada foi cobrado, então a mesma chave vale quando o cartão volta.
    shop.clock.now += WINDOW
    assert (await submit(shop.client, key=key, payment=card_payment())).status_code == 201


async def test_cards_sent_at_the_same_time_do_not_slip_past_the_brake(shop: Shop) -> None:
    """A recusa demora: contar só as que já voltaram deixaria passar tudo o que fosse enviado antes da primeira."""
    arrived, bank = asyncio.Event(), asyncio.Event()

    async def slow_bank(_order: Order) -> None:
        if len(shop.gateway.attempts) >= LIMIT:
            arrived.set()
        _ = await bank.wait()

    shop.gateway.before_charge = slow_bank
    async with asyncio.timeout(10), asyncio.TaskGroup() as group:
        sent = [group.create_task(submit(shop.client, payment=card_payment(DECLINED_CARD))) for _ in range(5 * LIMIT)]
        _ = await arrived.wait()
        # O Pix não espera vaga.
        shop.gateway.before_charge = None
        assert (await submit(shop.client)).status_code == 201
        bank.set()
    codes = [task.result().status_code for task in sent]
    assert (codes.count(402), codes.count(429)) == (LIMIT, 4 * LIMIT)
    _ = assert_problem(await submit(shop.client, payment=card_payment()), 429, "rate-limited")


async def test_every_ending_of_a_charge_returns_its_place(shop: Shop) -> None:
    failures = [PaymentUnavailableError(), PaymentUnavailableError(charge_possible=True), PaymentAmbiguousError()]
    for turn in range(3 * LIMIT):
        failure = failures[turn % len(failures)]

        async def fail(_order: Order, failure: Exception = failure) -> None:
            raise failure

        shop.gateway.before_charge = fail
        assert (await submit(shop.client, payment=card_payment())).status_code in {201, 503}
    shop.gateway.before_charge = None
    assert (await submit(shop.client, payment=card_payment())).status_code == 201


async def test_the_pause_does_not_touch_orders_already_placed(shop: Shop) -> None:
    accepted, declined = str(uuid4()), str(uuid4())
    first = await submit(shop.client, key=accepted, payment=card_payment())
    _ = await submit(shop.client, key=declined, payment=card_payment(DECLINED_CARD))
    await shop.decline_cards(LIMIT - 1)
    again = await submit(shop.client, key=accepted, payment=card_payment())
    assert again.status_code == 201
    assert order_id_of(again) == order_id_of(first)
    replay = await submit(shop.client, key=declined, payment=card_payment(DECLINED_CARD))
    _ = assert_problem(replay, 402, "payment-declined")


async def test_replays_of_a_declined_order_do_not_count(shop: Shop) -> None:
    key = str(uuid4())
    for _ in range(LIMIT + 1):
        refused = await submit(shop.client, key=key, payment=card_payment(DECLINED_CARD))
        _ = assert_problem(refused, 402, "payment-declined")
    assert (await submit(shop.client, payment=card_payment())).status_code == 201


async def test_a_declined_pix_neither_counts_nor_talks_about_a_card(shop: Shop) -> None:
    async def refuse(_order: Order) -> None:
        message = "O banco não aceitou os dados do pagador."
        raise PaymentDeclinedError(message)

    shop.gateway.before_charge = refuse
    keys = [str(uuid4()) for _ in range(LIMIT)]
    for key in keys * 2:
        refused = assert_problem(await submit(shop.client, key=key), 402, "payment-declined")
        assert "cart" not in str(refused["detail"]).lower()
    shop.gateway.before_charge = None
    assert as_object(await submit(shop.client, payment=card_payment()))["status"] == "pending"


async def _pay_from(running: Production, address: str) -> int:
    answer = await running.client.post(
        "/api/orders",
        json=pix_payload(payment=card_payment()),
        headers={"Idempotency-Key": str(uuid4()), "CF-Connecting-IP": address},
    )
    return answer.status_code


async def test_many_addresses_share_the_same_brake(tmp_path: Path) -> None:
    async with running_production(tmp_path, rate_limit_card_declines=LIMIT) as running:
        running.network.answers["payments"] = errors("invalid_creditCard")
        codes = [await _pay_from(running, f"2001:db8:{turn}::1") for turn in range(1, 2 * LIMIT + 1)]
        assert codes == [402] * LIMIT + [429] * LIMIT
        assert running.charges() == LIMIT


async def test_a_few_addresses_testing_many_cards_trip_the_brake(tmp_path: Path) -> None:
    """Um teto de recusas por endereço deixaria estes três testarem cartões sem nunca acionar a pausa."""
    async with running_production(tmp_path, rate_limit_card_declines=12) as running:
        running.network.answers["payments"] = errors("invalid_creditCard")
        codes = [await _pay_from(running, f"198.51.100.{turn % 3 + 1}") for turn in range(15)]
        assert codes == [402] * 12 + [429] * 3
        assert running.charges() == 12


async def test_one_ipv6_customer_pauses_only_itself(tmp_path: Path) -> None:
    """Um servidor alugado recebe 65 mil redes /64. Sozinho, ele não pode parar o cartão de todos os convidados."""
    async with running_production(tmp_path, rate_limit_card_declines=30, rate_limit_orders=10) as running:
        running.network.answers["payments"] = errors("invalid_creditCard")
        codes = [await _pay_from(running, f"2001:db8:1:{turn:x}::1") for turn in range(20)]
        assert codes == [402] * 10 + [429] * 10
        running.network.answers["payments"] = reply(200, {"id": "pay_ok"})
        assert await _pay_from(running, "2001:db8:2::1") == 201
        assert await _pay_from(running, "198.51.100.7") == 201


async def test_a_refused_payer_does_not_count_as_a_refused_card(tmp_path: Path) -> None:
    async with running_production(tmp_path, rate_limit_card_declines=LIMIT) as running:
        running.network.answers["customers"] = errors("invalid_email")
        for turn in range(1, 2 * LIMIT + 1):
            assert await _pay_from(running, f"198.51.100.{turn}") == 402
        assert running.charges() == 0
        running.network.answers["customers"] = reply(200, {"id": "cus_1"})
        assert await _pay_from(running, "198.51.100.1") == 201
