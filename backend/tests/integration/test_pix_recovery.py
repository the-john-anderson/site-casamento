"""O QR Code que faltou volta sozinho: sem segunda cobrança, sem martelar o gateway e sem prender a página."""

import asyncio
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, override
from uuid import uuid4

import httpx
import pytest

from app.application.pix_recovery import RETRY_SECONDS, PixRecovery
from app.domain.errors import PaymentAmbiguousError, PaymentUnavailableError, StorageError
from app.domain.models import ChargeState, OrderStatus
from tests.adversarial.support import ScriptedGateway, as_object, order_id_of, place, submit
from tests.conftest import World, build_world
from tests.factories import CardPaymentFactory, OrderFactory, PaymentEventFactory, PlaceOrderFactory
from tests.fake_clock import FakeClock

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator

    from app.domain.models import Catalog, Charge, Order, OrderId, PaymentCapabilities, PlaceOrder
    from app.infra.db.database import Database

pytestmark = pytest.mark.anyio


@dataclass
class CodelessGateway(ScriptedGateway):
    """Cria a cobrança, mas a leitura do QR Code falha; as consultas seguintes já o encontram."""

    finds: list[OrderId] = field(default_factory=list)

    @override
    async def create_charge(self, order: Order, command: PlaceOrder, *, client_ip: str) -> Charge:
        charge = await super().create_charge(order, command, client_ip=client_ip)
        return charge.model_copy(update={"pix": None})

    @override
    async def find_charge(self, order: Order) -> Charge | None:
        self.finds.append(order.id)
        return await super().find_charge(order)


@pytest.fixture
def gateway(capabilities: PaymentCapabilities) -> CodelessGateway:
    return CodelessGateway(capabilities)


@pytest.fixture
def shop(database: Database, catalog: Catalog, gateway: CodelessGateway) -> World:
    return build_world(database, catalog, gateway)


@pytest.fixture
async def guest(shop: World) -> AsyncGenerator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=shop.app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as opened:
        yield opened


@asynccontextmanager
async def _running(recovery: PixRecovery) -> AsyncGenerator[None]:
    task = asyncio.create_task(recovery.run())
    try:
        yield
        assert not task.done()
    finally:
        _ = task.cancel()
        _ = await asyncio.wait([task])


async def _until_code(shop: World, order_id: OrderId) -> Order:
    async with asyncio.timeout(5):
        while True:
            order = await shop.orders.get(order_id)
            if order is not None and order.pix is not None:
                return order
            await asyncio.sleep(0.005)


async def test_following_the_order_finds_the_code_without_a_second_charge(
    guest: httpx.AsyncClient, shop: World, gateway: CodelessGateway
) -> None:
    created = await submit(guest)
    path = f"/api/orders/{order_id_of(created)}"
    async with _running(shop.pix_recovery):
        for response in (created, await guest.get(path)):
            assert as_object(response)["pix"] is None
        stored = await _until_code(shop, order_id_of(created))
    assert stored.pix is not None
    assert stored.pix.copy_paste in (await guest.get(path)).text
    assert stored.charge_state is ChargeState.CREATED
    assert len(gateway.attempts) == len(gateway.finds) == 1


async def test_a_slow_gateway_holds_neither_the_page_nor_other_orders(
    guest: httpx.AsyncClient, shop: World, gateway: CodelessGateway
) -> None:
    slow, other = await submit(guest), await submit(guest, nickname="Outra pessoa")
    asked, answered = asyncio.Event(), asyncio.Event()

    async def stall(order: Order) -> None:
        if order.id == order_id_of(slow):
            asked.set()
            _ = await answered.wait()

    gateway.before_find = stall
    async with _running(shop.pix_recovery), asyncio.timeout(5):
        for created in (slow, other):
            assert (await guest.get(f"/api/orders/{order_id_of(created)}")).status_code == 200
        _ = await asked.wait()
        _ = await _until_code(shop, order_id_of(other))
        waiting = await guest.get(f"/api/orders/{order_id_of(slow)}")
        assert waiting.status_code == 200
        assert as_object(waiting)["pix"] is None
        # Uma nova rodada durante a consulta lenta desiste em vez de entrar na fila.
        await shop.checkout.recover_pix_code(order_id_of(slow))
        assert gateway.finds.count(order_id_of(slow)) == 1
        answered.set()
        _ = await _until_code(shop, order_id_of(slow))
    assert len(gateway.attempts) == 2


async def test_each_order_is_looked_up_once_per_interval(shop: World, gateway: CodelessGateway) -> None:
    lookups: asyncio.Queue[OrderId] = asyncio.Queue()

    async def unavailable(order: Order) -> None:
        lookups.put_nowait(order.id)
        raise PaymentUnavailableError

    gateway.before_find = unavailable
    clock = FakeClock()
    recovery = PixRecovery(shop.checkout, clock=clock)
    first, second = await place(shop), await place(shop)

    async def follow(order: Order, *, looked_up: bool) -> None:
        for _ in range(5):
            recovery.request(order)
        if looked_up:
            async with asyncio.timeout(5):
                assert await lookups.get() == order.id
        await asyncio.sleep(0.02)
        assert lookups.empty()

    async with _running(recovery):
        await follow(first, looked_up=True)
        await follow(second, looked_up=True)
        clock.now += RETRY_SECONDS - 1
        await follow(first, looked_up=False)
        clock.now += 1
        await follow(first, looked_up=True)


@pytest.mark.parametrize("error", [PaymentUnavailableError(), StorageError()])
async def test_a_failed_lookup_leaves_room_for_the_next(
    shop: World,
    gateway: CodelessGateway,
    error: PaymentUnavailableError | StorageError,
    caplog: pytest.LogCaptureFixture,
) -> None:
    failed = asyncio.Event()

    async def fail(_order: Order) -> None:
        failed.set()
        raise error

    gateway.before_find = fail
    clock = FakeClock()
    recovery = PixRecovery(shop.checkout, clock=clock)
    order = await place(shop)
    async with _running(recovery):
        recovery.request(order)
        async with asyncio.timeout(5):
            _ = await failed.wait()
        gateway.before_find = None
        clock.now += RETRY_SECONDS
        recovery.request(order)
        _ = await _until_code(shop, order.id)
    assert "pix_recovery_postponed" in caplog.text
    assert len(gateway.attempts) == 1


async def test_an_ambiguous_charge_unknown_to_the_gateway_stays_as_it_is(shop: World, gateway: CodelessGateway) -> None:
    async def time_out(_order: Order) -> None:
        raise PaymentAmbiguousError

    gateway.before_charge = time_out
    order = await place(shop)
    await shop.checkout.recover_pix_code(order.id)
    assert gateway.finds == [order.id]
    assert await shop.orders.get(order.id) == order
    assert order.charge_state is ChargeState.AMBIGUOUS
    assert len(gateway.attempts) == 1


async def test_payment_during_the_lookup_is_kept(shop: World, gateway: CodelessGateway) -> None:
    async def pay_meanwhile(order: Order) -> None:
        assert await shop.payment_events.handle(PaymentEventFactory.build(order_id=order.id)) is OrderStatus.PAID

    gateway.before_find = pay_meanwhile
    order = await place(shop)
    await shop.checkout.recover_pix_code(order.id)
    assert await shop.orders.get_status(order.id) is OrderStatus.PAID
    # Pago antes da vez dele na fila: nem consulta.
    await shop.checkout.recover_pix_code(order.id)
    assert gateway.finds == [order.id]


async def test_a_stranger_cannot_trigger_a_lookup(
    guest: httpx.AsyncClient, shop: World, gateway: CodelessGateway
) -> None:
    created = await submit(guest)
    guest.cookies.clear()
    async with _running(shop.pix_recovery):
        assert (await guest.get(f"/api/orders/{order_id_of(created)}")).status_code == 404
        await asyncio.sleep(0.02)
    await shop.checkout.recover_pix_code(OrderFactory.build().id)
    assert gateway.finds == []


async def test_orders_that_need_no_code_are_left_alone(shop: World, gateway: CodelessGateway) -> None:
    card = await place(shop, PlaceOrderFactory.build(payment=CardPaymentFactory.build()), key=uuid4())
    pix = await place(shop)
    settled = [
        card,
        pix.model_copy(update={"status": OrderStatus.PAID}),
        pix.model_copy(update={"charge_state": ChargeState.NOT_CHARGED}),
        pix.model_copy(update={"pix": shop.gateway.charges[pix.id].pix}),
    ]
    async with _running(shop.pix_recovery):
        for order in settled:
            shop.pix_recovery.request(order)
        await asyncio.sleep(0.02)
    assert gateway.finds == []
