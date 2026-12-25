from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import uuid4

import anyio
import pytest
import time_machine

from app.application.email_worker import MAX_AGE, EmailOutboxWorker
from app.domain.errors import EmailDeliveryError
from app.domain.models import EmailKind, EmailMessage, Order, OutboxEmail
from tests.adversarial.support import next_email_at
from tests.factories import PaymentEventFactory, PlaceOrderFactory

if TYPE_CHECKING:
    from tests.conftest import World

pytestmark = pytest.mark.anyio


@dataclass
class FakeMail:
    """Compõe e envia sem rede; `failures` diz como as próximas tentativas falham."""

    has_recipient: bool = True
    failures: list[EmailDeliveryError] = field(default_factory=list)
    sent: list[EmailMessage] = field(default_factory=list)
    delivered: anyio.Event = field(default_factory=anyio.Event)

    def compose(self, email: OutboxEmail, order: Order) -> EmailMessage | None:
        if not self.has_recipient or order.payer_email is None:
            return None
        return EmailMessage(
            id=email.id, kind=email.kind, to=(order.payer_email,), subject="Oi", html="<p>Oi</p>", text="Oi"
        )

    async def send(self, message: EmailMessage) -> None:
        if self.failures:
            raise self.failures.pop()
        self.sent.append(message)
        if len(self.sent) == len(EmailKind):
            self.delivered.set()


async def _paid_order(world: World) -> None:
    placed = await world.checkout.place_order(PlaceOrderFactory.build(), idempotency_key=uuid4(), client_ip="::1")
    _ = await world.payment_events.handle(PaymentEventFactory.build(order_id=placed.order.id))


def _worker(world: World, mail: FakeMail) -> EmailOutboxWorker:
    return EmailOutboxWorker(
        outbox=world.outbox, orders=world.orders, composer=mail, service=mail, order_locks=world.order_locks
    )


async def _pending(world: World, *, after: timedelta) -> int:
    return len(await world.outbox.due_emails(now=datetime.now(UTC) + after, limit=50))


async def test_sends_each_email_once(world: World) -> None:
    await _paid_order(world)
    mail = FakeMail()
    worker = _worker(world, mail)
    assert await worker.process_due() == 2
    assert await worker.process_due() == 0
    assert {message.kind for message in mail.sent} == set(EmailKind)


async def test_retries_with_backoff(world: World) -> None:
    await _paid_order(world)
    mail = FakeMail(failures=[EmailDeliveryError("http_503", retryable=True)] * 2)
    assert await _worker(world, mail).process_due() == 2
    assert mail.sent == []
    assert await _pending(world, after=timedelta(seconds=20)) == 0
    assert await _pending(world, after=timedelta(seconds=40)) == 2


async def test_gives_up_on_permanent_failures_and_missing_recipients(world: World) -> None:
    await _paid_order(world)
    mail = FakeMail(failures=[EmailDeliveryError("http_422", retryable=False)] * 2)
    assert await _worker(world, mail).process_due() == 2
    assert await _pending(world, after=timedelta(days=30)) == 0
    await _paid_order(world)
    assert await _worker(world, FakeMail(has_recipient=False)).process_due() == 2
    assert await _pending(world, after=timedelta(days=30)) == 0


async def test_gives_up_by_age_after_trying_at_least_hourly(world: World) -> None:
    await _paid_order(world)
    worker = _worker(world, FakeMail(failures=[EmailDeliveryError("ReadTimeout", retryable=True)] * 1000))
    start = await next_email_at(world)
    assert start is not None
    last = start
    while (due := await next_email_at(world)) is not None:
        # Um segundo de folga: a viagem no tempo arredonda os microssegundos.
        now = due + timedelta(seconds=1)
        assert now - last <= timedelta(hours=1, seconds=1)
        with time_machine.travel(now, tick=False):
            assert await worker.process_due() == 2
        last = now
    assert MAX_AGE <= last - start <= MAX_AGE + timedelta(hours=1, seconds=1)
    assert await _pending(world, after=timedelta(days=30)) == 0


async def test_running_worker_reacts_to_wake(world: World) -> None:
    mail = FakeMail()
    worker = _worker(world, mail)
    async with anyio.create_task_group() as tasks:
        _ = tasks.start_soon(worker.run)
        await anyio.sleep(0.05)
        await _paid_order(world)
        worker.wake()
        with anyio.fail_after(5):
            await mail.delivered.wait()
        tasks.cancel_scope.cancel()
    assert len(mail.sent) == 2


async def test_worker_survives_a_storage_failure(world: World) -> None:
    worker = _worker(world, FakeMail())
    await world.database.close()
    with anyio.move_on_after(0.1) as scope:
        await worker.run()
    assert scope.cancelled_caught
