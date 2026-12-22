"""Cada adaptador oferece tudo o que a porta promete, com os mesmos parâmetros."""

from annotationlib import Format
from inspect import iscoroutinefunction, signature
from typing import TYPE_CHECKING, Final, cast, get_protocol_members, is_protocol

import pytest

from app.application.email_worker import EmailOutboxWorker
from app.domain import ports
from app.infra.db.admin import SqliteAdminRepository
from app.infra.db.mural import SqliteMuralRepository
from app.infra.db.orders import SqliteOrderRepository, SqlitePaymentEventTransaction
from app.infra.db.outbox import SqliteEmailOutbox
from app.infra.email.composer import ThemedEmailComposer
from app.infra.email.services import MockEmailService, ResendEmailService
from app.infra.notifier import InProcessNotifier
from app.infra.payments.asaas import AsaasPaymentGateway
from app.infra.payments.mock import MockPaymentGateway
from app.infra.security.rate_limit import SlidingWindowCardBrake

if TYPE_CHECKING:
    from collections.abc import Callable

ADAPTERS: Final[list[tuple[type, type]]] = [
    (ports.PaymentGateway, AsaasPaymentGateway),
    (ports.PaymentGateway, MockPaymentGateway),
    (ports.EmailService, ResendEmailService),
    (ports.EmailService, MockEmailService),
    (ports.PaymentEventTransaction, SqlitePaymentEventTransaction),
    (ports.OrderRepository, SqliteOrderRepository),
    (ports.MuralRepository, SqliteMuralRepository),
    (ports.AdminRepository, SqliteAdminRepository),
    (ports.EmailOutbox, SqliteEmailOutbox),
    (ports.OrderNotifier, InProcessNotifier),
    (ports.Wakeable, EmailOutboxWorker),
    (ports.EmailComposer, ThemedEmailComposer),
    (ports.CardBrake, SlidingWindowCardBrake),
]


def _shape(owner: type, name: str) -> object:
    """Parâmetros e tipo de chamada; os textos das anotações ficam por conta do basedpyright."""
    member = cast("Callable[..., object] | property", getattr(owner, name))
    if isinstance(member, property):
        return property
    parameters = signature(member, annotation_format=Format.STRING).parameters.values()
    return iscoroutinefunction(member), [(parameter.name, parameter.kind) for parameter in parameters]


@pytest.mark.parametrize(("port", "adapter"), ADAPTERS)
def test_adapters_offer_the_whole_port(port: type, adapter: type) -> None:
    members = get_protocol_members(port)
    assert members
    assert {name: _shape(adapter, name) for name in members} == {name: _shape(port, name) for name in members}


def test_no_port_is_left_without_an_adapter() -> None:
    declared = {
        value
        for value in cast("dict[str, object]", vars(ports)).values()
        if isinstance(value, type) and is_protocol(value) and value.__module__ == ports.__name__
    }
    assert declared == {port for port, _ in ADAPTERS}
