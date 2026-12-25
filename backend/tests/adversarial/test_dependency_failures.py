"""Gateway e e-mail falhando nos piores momentos: nunca cobrar duas vezes, nunca perder o pagamento."""

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Final
from uuid import uuid4

import httpx
import pytest
import time_machine

from app.application.email_worker import EmailOutboxWorker
from app.domain.errors import (
    EmailDeliveryError,
    PaymentAmbiguousError,
    PaymentDeclinedError,
    PaymentUnavailableError,
    StorageError,
)
from app.domain.models import (
    ChargeState,
    EmailKind,
    EmailMessage,
    Order,
    OrderStatus,
    OutboxEmail,
    PaymentEventKind,
)
from tests.adversarial.support import (
    ScriptedGateway,
    as_object,
    assert_problem,
    next_email_at,
    order_id_of,
    place,
    submit,
)
from tests.conftest import World, build_world
from tests.factories import DECLINED_CARD, PaymentEventFactory, card_payment

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator

    from app.domain.errors import DomainError
    from app.domain.models import Catalog, PaymentCapabilities
    from app.infra.db.database import Database

pytestmark = pytest.mark.anyio

LATER: Final = timedelta(days=30)


@pytest.fixture
def gateway(capabilities: PaymentCapabilities) -> ScriptedGateway:
    return ScriptedGateway(capabilities)


@pytest.fixture
def shop(database: Database, catalog: Catalog, gateway: ScriptedGateway) -> World:
    return build_world(database, catalog, gateway)


@pytest.fixture
async def buyer(shop: World) -> AsyncGenerator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=shop.app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as opened:
        yield opened


async def _confirm(shop: World, order: Order) -> OrderStatus | None:
    return await shop.payment_events.handle(PaymentEventFactory.build(order_id=order.id, value=order.total))


async def test_webhook_before_the_charge_returns(
    buyer: httpx.AsyncClient, shop: World, gateway: ScriptedGateway
) -> None:
    async def pay_first(order: Order) -> None:
        assert await _confirm(shop, order) is OrderStatus.PAID

    gateway.before_charge = pay_first
    created = await submit(buyer, payment=card_payment())
    assert created.status_code == 201
    assert as_object(created)["status"] == "paid"
    stored = await shop.orders.get(order_id_of(created))
    assert stored is not None
    assert stored.charge_state is ChargeState.CREATED
    assert stored.gateway_payment_id


async def test_webhook_during_an_ambiguous_timeout(
    buyer: httpx.AsyncClient, shop: World, gateway: ScriptedGateway
) -> None:
    async def pay_then_time_out(order: Order) -> None:
        _ = await _confirm(shop, order)
        raise PaymentAmbiguousError

    gateway.before_charge = pay_then_time_out
    key = str(uuid4())
    for _ in range(3):
        response = await submit(buyer, key=key, payment=card_payment())
        assert as_object(response)["status"] == "paid"
    assert len(gateway.attempts) == 1


@pytest.mark.parametrize(
    ("error", "status", "slug", "attempts"),
    [
        (PaymentAmbiguousError(), 201, None, 1),
        (PaymentUnavailableError(charge_possible=True), 503, "payment-unavailable", 1),
        (PaymentUnavailableError(), 503, "payment-unavailable", 4),
        (PaymentDeclinedError(), 402, "payment-declined", 1),
        (RuntimeError(f"resposta estranha {DECLINED_CARD}"), 500, "internal", 1),
    ],
)
async def test_retries_charge_again_only_when_nothing_was_charged(
    buyer: httpx.AsyncClient,
    gateway: ScriptedGateway,
    error: DomainError | RuntimeError,
    status: int,
    slug: str | None,
    attempts: int,
) -> None:
    async def fail(_order: Order) -> None:
        raise error

    gateway.before_charge = fail
    key = str(uuid4())
    first = await submit(buyer, key=key, payment=card_payment())
    assert first.status_code == status
    if slug is not None:
        _ = assert_problem(first, status, slug)
    assert DECLINED_CARD not in first.text
    for _ in range(3):
        _ = await submit(buyer, key=key, payment=card_payment())
    assert len(gateway.attempts) == attempts


async def test_reconciliation_failure_never_becomes_a_new_charge(
    buyer: httpx.AsyncClient, gateway: ScriptedGateway
) -> None:
    async def time_out(_order: Order) -> None:
        raise PaymentAmbiguousError

    async def offline(_order: Order) -> None:
        raise PaymentUnavailableError

    gateway.before_charge, gateway.before_find = time_out, offline
    key = str(uuid4())
    assert (await submit(buyer, key=key)).status_code == 201
    _ = assert_problem(await submit(buyer, key=key), 503, "payment-unavailable")
    gateway.before_charge = gateway.before_find = None
    assert as_object(await submit(buyer, key=key))["status"] == "pending"
    assert len(gateway.attempts) == 1


async def test_a_late_confirmation_beats_an_immediate_decline(buyer: httpx.AsyncClient, shop: World) -> None:
    key = str(uuid4())
    _ = assert_problem(await submit(buyer, key=key, payment=card_payment(DECLINED_CARD)), 402, "payment-declined")
    async with shop.database.read() as connection, connection.execute("SELECT id FROM orders") as cursor:
        row = await cursor.fetchone()
    assert row is not None
    event = PaymentEventFactory.build(order_id=None).model_dump_json()
    assert '"order_id":null' in event
    paid = PaymentEventFactory.build().model_validate_json(event.replace('"order_id":null', f'"order_id":"{row[0]}"'))
    assert await shop.payment_events.handle(paid) is OrderStatus.PAID
    replay = await submit(buyer, key=key, payment=card_payment(DECLINED_CARD))
    assert as_object(replay)["status"] == "paid"


@dataclass
class FlakyMail:
    """E-mail que falha conforme o roteiro: `None` entrega, erro é levantado."""

    script: dict[EmailKind, list[EmailDeliveryError]] = field(default_factory=dict)
    sent: list[EmailMessage] = field(default_factory=list)

    def compose(self, email: OutboxEmail, order: Order) -> EmailMessage | None:
        if order.payer_email is None:
            return None
        return EmailMessage(
            id=email.id, kind=email.kind, to=(order.payer_email,), subject="Oi", html="<p>Oi</p>", text="Oi"
        )

    async def send(self, message: EmailMessage) -> None:
        if errors := self.script.get(message.kind):
            raise errors.pop()
        self.sent.append(message)


def _worker(shop: World, mail: FlakyMail) -> EmailOutboxWorker:
    return EmailOutboxWorker(
        outbox=shop.outbox, orders=shop.orders, composer=mail, service=mail, order_locks=shop.order_locks
    )


async def test_one_broken_email_does_not_hold_the_other(shop: World) -> None:
    _ = await _confirm(shop, await place(shop))
    refused = EmailDeliveryError("http_422", retryable=False)
    mail = FlakyMail({EmailKind.COUPLE_ALERT: [refused]})
    assert await _worker(shop, mail).process_due() == 2
    assert [message.kind for message in mail.sent] == [EmailKind.GUEST_RECEIPT]
    assert await shop.outbox.due_emails(now=datetime.now(UTC) + LATER, limit=10) == ()


async def test_the_provider_recovers_after_hours_and_each_email_leaves_once(shop: World) -> None:
    _ = await _confirm(shop, await place(shop))
    refused = EmailDeliveryError("http_429", retryable=True)
    mail = FlakyMail({kind: [refused] * 1000 for kind in EmailKind})
    worker = _worker(shop, mail)
    start = datetime.now(UTC)
    # Segue os horários que o próprio worker marcou, como a cota diária do Resend esgotada por dois dias.
    while (due := await next_email_at(shop)) is not None and due < start + timedelta(hours=48):
        with time_machine.travel(due + timedelta(seconds=1), tick=False):
            assert await worker.process_due() == 2
    assert mail.sent == []
    assert due is not None
    mail.script.clear()
    with time_machine.travel(due + timedelta(seconds=1), tick=False):
        assert await worker.process_due() == 2
    assert sorted(message.kind for message in mail.sent) == sorted(EmailKind)
    with time_machine.travel(start + LATER, tick=False):
        assert await worker.process_due() == 0


async def test_a_crash_after_sending_repeats_the_same_message_id(shop: World, monkeypatch: pytest.MonkeyPatch) -> None:
    """O provedor deduplica pelo id, então o reenvio não vira um segundo e-mail."""
    _ = await _confirm(shop, await place(shop))
    mail = FlakyMail()

    async def broken(*_args: object, **_kwargs: object) -> None:
        raise StorageError

    with monkeypatch.context() as patch:
        patch.setattr(type(shop.outbox), "mark_sent", broken)
        with pytest.raises(StorageError):
            _ = await _worker(shop, mail).process_due()
    assert await _worker(shop, mail).process_due() == 2
    first, *again = [message.id for message in mail.sent]
    assert first in again
    assert len(set(again)) == len(EmailKind)


async def test_email_trouble_never_undoes_a_payment(shop: World) -> None:
    order = await place(shop)
    _ = await _confirm(shop, order)
    refused = EmailDeliveryError("http_422", retryable=False)
    _ = await _worker(shop, FlakyMail({kind: [refused] for kind in EmailKind})).process_due()
    assert await shop.orders.get_status(order.id) is OrderStatus.PAID


async def test_database_failure_during_a_webhook_is_retryable(shop: World, monkeypatch: pytest.MonkeyPatch) -> None:
    """Se a transação falha no meio, o evento não fica marcado como visto e a nova entrega funciona."""
    order = await place(shop)
    event = PaymentEventFactory.build(order_id=order.id)
    refund = PaymentEventFactory.build(order_id=order.id, kind=PaymentEventKind.REFUNDED)

    async def broken(*_args: object, **_kwargs: object) -> None:
        raise StorageError

    with monkeypatch.context() as patch:
        patch.setattr("app.infra.db.orders.SqlitePaymentEventTransaction.enqueue_email", broken)
        with pytest.raises(StorageError):
            _ = await shop.payment_events.handle(event)
    assert await shop.orders.get_status(order.id) is OrderStatus.PENDING
    assert shop.signals.notified == []
    assert await shop.payment_events.handle(event) is OrderStatus.PAID
    assert await shop.payment_events.handle(refund) is OrderStatus.REFUNDED
