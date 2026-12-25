"""`not_charged` só aparece com certeza: um falso aqui levaria o convidado a pagar duas vezes."""

from typing import TYPE_CHECKING, Final
from uuid import UUID, uuid4

import httpx
import pytest

from app.domain.errors import PaymentAmbiguousError, PaymentUnavailableError, StorageError
from app.infra.db.orders import SqliteOrderRepository
from tests.adversarial.production import running_production
from tests.adversarial.support import ScriptedGateway, as_object, assert_problem, order_id_of, submit
from tests.conftest import World, build_world
from tests.factories import DECLINED_CARD, PaymentEventFactory, card_payment, pix_payload
from tests.fake_http import Reply, errors, reply

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator
    from pathlib import Path

    from app.domain.models import Catalog, Order, PaymentCapabilities
    from app.infra.db.database import Database

pytestmark = pytest.mark.anyio

GUEST: Final = "127.0.0.1"


@pytest.fixture
def gateway(capabilities: PaymentCapabilities) -> ScriptedGateway:
    return ScriptedGateway(capabilities)


@pytest.fixture
def shop(database: Database, catalog: Catalog, gateway: ScriptedGateway) -> World:
    return build_world(database, catalog, gateway)


@pytest.fixture
async def buyer(shop: World) -> AsyncGenerator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=shop.app, raise_app_exceptions=False, client=(GUEST, 1234))
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


async def _limited(shop: World, buyer: httpx.AsyncClient, key: str) -> dict[str, object]:
    """O que responde o limite de pedidos por IP, já esgotado, a mais um envio desta chave."""
    while shop.rate_limits.orders.hit(GUEST) is None:
        pass
    return assert_problem(await submit(buyer, key=key), 429, "rate-limited")


@pytest.mark.parametrize(
    ("route", "answer", "certain"),
    [
        ("customers", reply(500), True),
        ("customers", httpx.ReadTimeout("demorou"), True),
        ("payments", httpx.ConnectError("sem rede"), True),
        ("payments", errors("invalid_action"), True),
        ("payments", reply(401), True),
        ("payments", reply(408), False),
        ("payments", reply(500), False),
        ("payments", reply(302), False),
    ],
)
async def test_an_unavailable_gateway_says_when_nothing_was_charged(
    tmp_path: Path, route: str, answer: Reply, *, certain: bool
) -> None:
    async with running_production(tmp_path) as running:
        running.network.answers[route] = answer
        problem = assert_problem(await running.order(payment=card_payment()), 503, "payment-unavailable")
        assert problem.get("not_charged") is (True if certain else None)


async def test_a_failed_lookup_of_an_uncertain_charge_promises_nothing(
    buyer: httpx.AsyncClient, gateway: ScriptedGateway
) -> None:
    async def time_out(_order: Order) -> None:
        raise PaymentAmbiguousError

    async def offline(_order: Order) -> None:
        raise PaymentUnavailableError

    gateway.before_charge, gateway.before_find = time_out, offline
    key = str(uuid4())
    assert (await submit(buyer, key=key)).status_code == 201
    assert "not_charged" not in assert_problem(await submit(buyer, key=key), 503, "payment-unavailable")


async def test_the_order_limit_is_sure_about_a_key_nobody_used(shop: World, buyer: httpx.AsyncClient) -> None:
    assert (await _limited(shop, buyer, str(uuid4())))["not_charged"] is True
    without_key = await buyer.post("/api/orders", json=pix_payload())
    assert "not_charged" not in assert_problem(without_key, 429, "rate-limited")


async def test_the_order_limit_is_sure_after_a_charge_that_never_started(
    shop: World, buyer: httpx.AsyncClient, gateway: ScriptedGateway
) -> None:
    async def offline(_order: Order) -> None:
        raise PaymentUnavailableError

    gateway.before_charge = offline
    key = str(uuid4())
    _ = assert_problem(await submit(buyer, key=key), 503, "payment-unavailable")
    assert (await _limited(shop, buyer, key))["not_charged"] is True


@pytest.mark.parametrize("failure", [None, PaymentAmbiguousError(), PaymentUnavailableError(charge_possible=True)])
async def test_the_order_limit_promises_nothing_after_a_possible_charge(
    shop: World, buyer: httpx.AsyncClient, gateway: ScriptedGateway, failure: Exception | None
) -> None:
    async def fail(_order: Order) -> None:
        if failure is not None:
            raise failure

    gateway.before_charge = fail
    key = str(uuid4())
    _ = await submit(buyer, key=key)
    assert "not_charged" not in await _limited(shop, buyer, key)


async def test_the_order_limit_promises_nothing_while_the_charge_is_running(
    shop: World, buyer: httpx.AsyncClient, gateway: ScriptedGateway
) -> None:
    key = str(uuid4())
    seen: list[dict[str, object]] = []

    async def look_from_another_tab(_order: Order) -> None:
        seen.append(await _limited(shop, buyer, key))

    gateway.before_charge = look_from_another_tab
    assert as_object(await submit(buyer, key=key))["status"] == "pending"
    assert ["not_charged" in problem for problem in seen] == [False]


async def test_an_outdated_acceptance_is_refused_with_certainty(
    buyer: httpx.AsyncClient, gateway: ScriptedGateway, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Sem a certeza, a tela prenderia a chave, e o corpo com a versão nova cairia em um 409."""
    never_sent = await submit(buyer, privacy_version="2020-01-01")
    assert assert_problem(never_sent, 422, "privacy-outdated")["not_charged"] is True
    assert gateway.attempts == []

    async def offline(_order: Order) -> None:
        raise PaymentUnavailableError

    gateway.before_charge = offline
    key = str(uuid4())
    _ = assert_problem(await submit(buyer, key=key), 503, "payment-unavailable")
    monkeypatch.setattr("app.application.checkout.PRIVACY_VERSION", "2099-01-01")
    assert assert_problem(await submit(buyer, key=key), 422, "privacy-outdated")["not_charged"] is True
    assert len(gateway.attempts) == 1


async def test_only_the_total_shown_on_the_page_is_charged(buyer: httpx.AsyncClient, gateway: ScriptedGateway) -> None:
    """Presente de R$ 320,00 com recado de R$ 1,00. A página aberta antes de o preço mudar mostrava outro valor."""
    for wrong in ("320.00", "320.99", "321.01", "0.00"):
        refused = assert_problem(await submit(buyer, expected_total=wrong), 422, "total-changed")
        assert refused["not_charged"] is True
        assert "Recarregue" in str(refused["detail"])
    assert gateway.attempts == []
    assert as_object(await submit(buyer, expected_total="321.00"))["total"] == "321.00"
    for malformed in ("321", "321,00", 321.0, "-321.00"):
        _ = assert_problem(await submit(buyer, expected_total=malformed), 422, "validation")


async def test_an_order_that_may_be_charged_comes_back_whatever_the_page_shows(
    buyer: httpx.AsyncClient, gateway: ScriptedGateway
) -> None:
    key = str(uuid4())
    first = order_id_of(await submit(buyer, key=key, expected_total="321.00"))
    assert order_id_of(await submit(buyer, key=key, expected_total="999.00")) == first
    assert len(gateway.attempts) == 1


async def test_a_new_try_of_an_uncharged_order_never_charges_the_old_price(
    buyer: httpx.AsyncClient, gateway: ScriptedGateway, shop: World
) -> None:
    async def offline(_order: Order) -> None:
        raise PaymentUnavailableError

    gateway.before_charge = offline
    key = str(uuid4())
    _ = assert_problem(await submit(buyer, key=key), 503, "payment-unavailable")
    gateway.before_charge = None
    # O pedido guardado ficou com o preço de antes: a tela recarregada mostra o novo.
    async with shop.database.transaction() as connection:
        _ = await connection.execute("UPDATE orders SET immortal_cents = 5000")
    assert assert_problem(await submit(buyer, key=key, expected_total="321.00"), 422, "total-changed")["not_charged"]
    assert len(gateway.attempts) == 1


@pytest.mark.parametrize("failure", [None, PaymentAmbiguousError(), PaymentUnavailableError(charge_possible=True)])
async def test_a_possible_charge_is_shown_even_with_an_outdated_acceptance(
    buyer: httpx.AsyncClient,
    shop: World,
    gateway: ScriptedGateway,
    monkeypatch: pytest.MonkeyPatch,
    failure: Exception | None,
) -> None:
    """Recusar aqui levaria o convidado a recarregar, começar outro pedido e pagar duas vezes."""

    async def fail(_order: Order) -> None:
        if failure is not None:
            raise failure

    gateway.before_charge = fail
    key = str(uuid4())
    _ = await submit(buyer, key=key)
    monkeypatch.setattr("app.application.checkout.PRIVACY_VERSION", "2099-01-01")
    repeated = await submit(buyer, key=key)
    assert repeated.status_code == 201, repeated.text
    order = await shop.orders.get_by_key(UUID(key))
    assert order is not None
    assert order_id_of(repeated) == order.id
    assert len(gateway.attempts) == 1


async def test_a_webhook_beats_what_the_gateway_answered(shop: World, buyer: httpx.AsyncClient) -> None:
    key = str(uuid4())
    refused = await submit(buyer, key=key, payment=card_payment(DECLINED_CARD))
    _ = assert_problem(refused, 402, "payment-declined")
    order = await shop.orders.get_by_key(UUID(key))
    assert order is not None
    _ = await shop.payment_events.handle(PaymentEventFactory.build(order_id=order.id))
    assert "not_charged" not in await _limited(shop, buyer, key)


async def test_a_webhook_during_the_failure_also_wins(
    shop: World, buyer: httpx.AsyncClient, gateway: ScriptedGateway
) -> None:
    async def pay_then_fail(order: Order) -> None:
        _ = await shop.payment_events.handle(PaymentEventFactory.build(order_id=order.id))
        raise PaymentUnavailableError

    gateway.before_charge = pay_then_fail
    assert "not_charged" not in assert_problem(await submit(buyer), 503, "payment-unavailable")


async def test_an_unreadable_database_promises_nothing(
    shop: World, buyer: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def broken(_self: SqliteOrderRepository, _key: UUID) -> Order | None:
        raise StorageError

    monkeypatch.setattr(SqliteOrderRepository, "get_by_key", broken)
    assert "not_charged" not in await _limited(shop, buyer, str(uuid4()))


async def test_the_general_limit_promises_nothing(shop: World, buyer: httpx.AsyncClient) -> None:
    while shop.rate_limits.requests.hit(GUEST) is None:
        pass
    assert "not_charged" not in assert_problem(await submit(buyer), 429, "rate-limited")


async def test_the_key_of_a_charge_that_never_started_still_refuses_another_body(
    buyer: httpx.AsyncClient, gateway: ScriptedGateway
) -> None:
    async def offline(_order: Order) -> None:
        raise PaymentUnavailableError

    gateway.before_charge = offline
    key = str(uuid4())
    problem = assert_problem(await submit(buyer, key=key, payment=card_payment()), 503, "payment-unavailable")
    assert problem["not_charged"] is True
    gateway.before_charge = None
    _ = assert_problem(await submit(buyer, key=key), 409, "idempotency-conflict")
    assert order_id_of(await submit(buyer))
