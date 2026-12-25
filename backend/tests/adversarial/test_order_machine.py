"""Máquina de estados contra o SQLite de verdade: qualquer ordem e repetição de eventos mantém as invariantes."""

import asyncio
import tempfile
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import TYPE_CHECKING, override
from uuid import uuid4

import pytest
from hypothesis import settings
from hypothesis import strategies as st
from hypothesis.stateful import (
    Bundle,
    RuleBasedStateMachine,
    initialize,
    invariant,
    rule,
    run_state_machine_as_test,
)

from app.application.mural import MuralService
from app.domain.errors import OrderPendingError
from app.domain.models import (
    ANONYMOUS_NICKNAME,
    EmailKind,
    ImmortalTier,
    OrderStatus,
    PaymentEvent,
    PaymentEventKind,
)
from app.domain.money import CENT
from app.infra.catalog import load_catalog
from app.infra.config import Settings
from app.infra.db.admin import SqliteAdminRepository
from app.infra.db.database import Database
from app.infra.db.mural import SqliteMuralRepository
from app.infra.payments.mock import MockPaymentGateway
from tests.adversarial.support import place
from tests.conftest import World, build_world, default_capabilities
from tests.factories import CardPaymentFactory, PaymentEventFactory, PlaceOrderFactory

if TYPE_CHECKING:
    from collections.abc import Coroutine

    from app.domain.models import Order, OrderId

_LISTING_LIMIT = 100


@dataclass
class Expected:
    """Modelo independente do pedido, escrito a partir da tabela de eventos do contrato."""

    order: Order
    status: OrderStatus = OrderStatus.PENDING
    times_paid: int = 0
    hidden: bool = False
    anonymized_at: datetime | None = None
    emails: frozenset[EmailKind] = frozenset()

    def apply(self, kind: PaymentEventKind, *, right_value: bool) -> bool:
        before = self.status
        if kind is PaymentEventKind.REFUNDED:
            self.status = OrderStatus.REFUNDED
        elif kind is PaymentEventKind.PAID and right_value and before not in {OrderStatus.PAID, OrderStatus.REFUNDED}:
            self.status = OrderStatus.PAID
            self.times_paid += 1
            # Sem os dados do convidado, só o casal é avisado.
            self.emails = frozenset({EmailKind.COUPLE_ALERT} if self.anonymized_at else EmailKind)
        elif kind is PaymentEventKind.EXPIRED and before is OrderStatus.PENDING:
            self.status = OrderStatus.EXPIRED
        elif kind is PaymentEventKind.DECLINED and before is OrderStatus.PENDING:
            self.status = OrderStatus.DECLINED
        return self.status is not before

    @property
    def in_mural(self) -> bool:
        has_message = self.order.message is not None and self.anonymized_at is None
        return self.status is OrderStatus.PAID and has_message and not self.hidden


@dataclass
class Book:
    orders: dict[OrderId, Expected] = field(default_factory=dict)
    delivered: set[str] = field(default_factory=set)
    changes: int = 0


class OrderMachine(RuleBasedStateMachine):
    placed: Bundle[OrderId] = Bundle("placed")
    events: Bundle[PaymentEvent] = Bundle("events")

    def __init__(self) -> None:
        super().__init__()
        self.runner: asyncio.Runner = asyncio.Runner()
        self.folder: tempfile.TemporaryDirectory[str] = tempfile.TemporaryDirectory()
        self.database: Database = Database(Path(self.folder.name) / "pokemart.db")
        self.world: World = build_world(
            self.database, load_catalog(Settings().catalog_path), MockPaymentGateway(default_capabilities())
        )
        self.mural: SqliteMuralRepository = SqliteMuralRepository(self.database)
        self.book: Book = Book()

    def run[T](self, work: Coroutine[object, object, T]) -> T:
        return self.runner.run(work)

    @initialize()
    def open_database(self) -> None:
        self.run(self.database.open())

    @rule(
        target=placed,
        tier=st.sampled_from(ImmortalTier),
        nickname=st.sampled_from(["Tia do Pavê", None]),
        installments=st.sampled_from([0, 1, 3, 7]),
    )
    def place_order(self, tier: ImmortalTier, nickname: str | None, installments: int) -> OrderId:
        has_message = tier is not ImmortalTier.NONE
        command = PlaceOrderFactory.build(
            immortal_tier=tier,
            message="Felicidades!" if has_message else None,
            nickname=nickname if has_message else None,
        )
        if installments:
            payment = CardPaymentFactory.build(installments=installments)
            command = command.model_copy(update={"payment": payment})
        order = self.run(place(self.world, command))
        self.book.orders[order.id] = Expected(order)
        return order.id

    @rule(
        target=events,
        order_id=placed,
        kind=st.sampled_from(PaymentEventKind),
        off_by=st.sampled_from(["0.00", "0.00", "0.00", "-100.00", "1000.00", "1e9999999"]),
        by_gateway_id=st.booleans(),
    )
    def deliver_event(
        self, order_id: OrderId, kind: PaymentEventKind, off_by: str, *, by_gateway_id: bool
    ) -> PaymentEvent:
        expected = self.book.orders[order_id]
        order = expected.order
        share = (order.total / order.installments).quantize(CENT)
        value = share + Decimal(off_by) if "e" not in off_by else Decimal(off_by)
        event = PaymentEventFactory.build(
            event_id=f"evt_{uuid4()}",
            kind=kind,
            value=value,
            order_id=None if by_gateway_id else order_id,
            payment_id=order.gateway_payment_id,
        )
        self._deliver(event, order_id)
        return event

    @rule(event=events, order_id=placed)
    def redeliver_event(self, event: PaymentEvent, order_id: OrderId) -> None:
        # A mesma chave de evento nunca faz efeito de novo, nem apontando para outro pedido.
        forged = event.model_copy(update={"order_id": order_id})
        for repeated in (event, forged):
            assert self.run(self.world.payment_events.handle(repeated)) is None

    @rule(target=events, order_id=placed)
    def event_for_nobody(self, order_id: OrderId) -> PaymentEvent:
        event = PaymentEventFactory.build(payment_id=f"pay_{uuid4()}")
        assert event.order_id != order_id
        assert self.run(self.world.payment_events.handle(event)) is None
        self.book.delivered.add(event.event_id)
        return event

    @rule(order_id=placed, hidden=st.booleans())
    def moderate(self, order_id: OrderId, *, hidden: bool) -> None:
        entries = self.run(self.mural.admin_entries(before=None, limit=_LISTING_LIMIT))
        for entry in entries:
            if entry.order_id == order_id:
                _ = self.run(self.mural.set_hidden(entry.id, hidden=hidden))
                self.book.orders[order_id].hidden = hidden

    @rule(order_id=placed)
    def anonymize(self, order_id: OrderId) -> None:
        expected = self.book.orders[order_id]
        if expected.status is OrderStatus.PENDING:
            with pytest.raises(OrderPendingError):
                _ = self.run(self.world.admin.anonymize(order_id))
            return
        erased = self.run(self.world.admin.anonymize(order_id))
        assert erased.anonymized_at is not None
        if expected.anonymized_at is None:
            expected.anonymized_at, expected.emails = erased.anonymized_at, frozenset()
        assert erased.anonymized_at == expected.anonymized_at

    @invariant()
    def statuses_match_the_model(self) -> None:
        for order_id, expected in self.book.orders.items():
            stored = self.run(self.world.orders.get(order_id))
            assert stored is not None
            assert stored.status is expected.status
            assert expected.times_paid <= 1
            assert (stored.paid_at is not None) is (expected.times_paid == 1)
            assert stored.total == expected.order.total
            assert stored.lines == expected.order.lines
            assert stored.gateway_payment_id == expected.order.gateway_payment_id

    @invariant()
    def only_the_anonymized_orders_lose_their_data(self) -> None:
        for order_id, expected in self.book.orders.items():
            stored = self.run(self.world.orders.get(order_id))
            assert stored is not None
            assert stored.anonymized_at == expected.anonymized_at
            texts = (stored.payer_name, stored.payer_email, stored.nickname, stored.message, stored.pix)
            order = expected.order
            # O código Pix só fica guardado enquanto o pedido espera o pagamento.
            pix = order.pix if stored.status is OrderStatus.PENDING else None
            original = (order.payer_name, order.payer_email, order.nickname, order.message, pix)
            assert texts == (original if expected.anonymized_at is None else (None,) * len(original))
            assert bool(self.run(self.world.orders.token_hashes(order_id))) is (expected.anonymized_at is None)

    @invariant()
    def emails_are_queued_once_per_payment(self) -> None:
        if not self.book.orders:
            return
        later = datetime.now(UTC) + timedelta(minutes=1)
        due = self.run(self.world.outbox.due_emails(now=later, limit=1000))
        queued = sorted((str(email.order_id), email.kind) for email in due)
        assert queued == sorted(
            (str(order_id), kind) for order_id, expected in self.book.orders.items() for kind in expected.emails
        )

    @invariant()
    def mural_shows_only_paid_visible_messages(self) -> None:
        if not self.book.orders:
            return
        page = self.run(MuralService(self.mural).public_page(before=None, limit=_LISTING_LIMIT))
        signed = sorted(
            (expected.order.immortal_tier.value, expected.order.nickname or ANONYMOUS_NICKNAME)
            for expected in self.book.orders.values()
            if expected.in_mural
        )
        assert sorted((entry.tier.value, entry.nickname) for entry in (*page.hall_of_fame, *page.entries)) == signed
        assert {entry.tier for entry in page.hall_of_fame} <= {ImmortalTier.GOLD, ImmortalTier.LEGENDARY}
        assert {entry.tier for entry in page.entries} <= {ImmortalTier.COMMON}

    @invariant()
    def totals_count_only_paid_orders(self) -> None:
        if not self.book.orders:
            return
        summary = self.run(SqliteAdminRepository(self.database).summary())
        paid = [expected.order for expected in self.book.orders.values() if expected.status is OrderStatus.PAID]
        assert summary.paid_orders == len(paid)
        assert summary.paid_total == sum((order.total for order in paid), Decimal(0))
        assert sum((item.total for item in summary.items), Decimal(0)) == summary.gifts_total

    @invariant()
    def followers_are_notified_once_per_change(self) -> None:
        assert len(self.world.signals.notified) == self.book.changes
        assert self.world.signals.wakes == sum(expected.times_paid for expected in self.book.orders.values())

    @override
    def teardown(self) -> None:
        self.run(self.database.close())
        self.runner.close()
        self.folder.cleanup()

    def _deliver(self, event: PaymentEvent, order_id: OrderId) -> None:
        expected = self.book.orders[order_id]
        share = expected.order.total / expected.order.installments
        value = event.value or Decimal(0)
        changed = expected.apply(event.kind, right_value=value.adjusted() < 6 and abs(value - share) < CENT)
        status = self.run(self.world.payment_events.handle(event))
        assert status is (expected.status if changed else None)
        self.book.delivered.add(event.event_id)
        self.book.changes += changed


# Ligar e desligar um SQLite por exemplo custa caro, por isso há menos exemplos aqui.
@pytest.mark.timeout(120)
def test_any_sequence_of_events_keeps_the_invariants() -> None:
    run_state_machine_as_test(OrderMachine, settings=settings(max_examples=40, stateful_step_count=25))
