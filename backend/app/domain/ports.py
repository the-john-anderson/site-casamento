"""Portas que a infraestrutura implementa."""

from typing import TYPE_CHECKING, Protocol

if TYPE_CHECKING:
    from contextlib import AbstractAsyncContextManager
    from datetime import datetime
    from uuid import UUID

    from app.domain.models import (
        AdminMuralEntry,
        Charge,
        ChargeState,
        EmailKind,
        EmailMessage,
        MuralEntry,
        MuralEntryId,
        NewOrder,
        Order,
        OrderId,
        OrderStatus,
        OutboxEmail,
        OutboxId,
        PaymentCapabilities,
        PaymentEvent,
        PlaceOrder,
        Reservation,
        SalesSummary,
        UnconfirmedOrder,
    )


class PaymentGateway(Protocol):
    @property
    def capabilities(self) -> PaymentCapabilities: ...

    async def create_charge(self, order: Order, command: PlaceOrder, *, client_ip: str) -> Charge:
        """Cria a cobrança uma única vez.

        Levanta `PaymentDeclinedError` (`PayerRejectedError` se a recusa foi dos dados do pagador, antes da cobrança),
        `PaymentUnavailableError` ou `PaymentAmbiguousError`.
        """
        ...

    async def find_charge(self, order: Order) -> Charge | None:
        """Procura uma cobrança já criada para o pedido, sem nunca criar outra."""
        ...


class EmailService(Protocol):
    async def send(self, message: EmailMessage) -> None:
        """Envia ou levanta `EmailDeliveryError`."""
        ...


class PaymentEventTransaction(Protocol):
    """Operações de um evento de pagamento, todas na mesma transação."""

    async def record_event(self, event: PaymentEvent, *, received_at: datetime) -> bool:
        """Devolve `False` se o evento já tinha sido registrado."""
        ...

    async def find_order(self, event: PaymentEvent) -> Order | None: ...

    async def set_status(self, order_id: OrderId, status: OrderStatus, *, paid_at: datetime | None) -> None: ...

    async def publish_mural_entry(self, entry_id: MuralEntryId, order_id: OrderId, *, at: datetime) -> None: ...

    async def remove_mural_entry(self, order_id: OrderId) -> None: ...

    async def enqueue_email(self, email_id: OutboxId, order_id: OrderId, kind: EmailKind, *, at: datetime) -> None: ...


class OrderRepository(Protocol):
    async def reserve(self, new_order: NewOrder) -> Reservation: ...

    async def add_token(self, order_id: OrderId, token_hash: str) -> None: ...

    async def token_hashes(self, order_id: OrderId) -> tuple[str, ...]: ...

    async def get(self, order_id: OrderId) -> Order | None: ...

    async def get_by_key(self, idempotency_key: UUID) -> Order | None: ...

    async def idempotency_key(self, order_id: OrderId) -> UUID | None: ...

    async def get_status(self, order_id: OrderId) -> OrderStatus | None: ...

    async def claim_charge(self, order_id: OrderId) -> bool:
        """Passa de `not_charged` para `in_flight`; `False` se outra requisição já passou."""
        ...

    async def save_charge(self, order_id: OrderId, charge: Charge) -> None: ...

    async def set_charge_state(self, order_id: OrderId, state: ChargeState) -> None: ...

    async def mark_declined(self, order_id: OrderId) -> None: ...

    async def unconfirmed_orders(self, *, attempted_before: datetime, limit: int) -> tuple[UnconfirmedOrder, ...]:
        """Pendentes sem cobrança registrada cuja última tentativa de cobrança é anterior ao prazo."""
        ...

    async def delete_unpaid(self, *, created_before: datetime, limit: int) -> int:
        """Apaga os recusados e os vencidos mais antigos que o prazo, com tudo o que é deles. Devolve quantos eram."""
        ...

    async def expire_unconfirmed(self, order_id: OrderId, *, attempted_before: datetime) -> bool:
        """Expira só se o pedido segue pendente, sem cobrança registrada nem tentativa nova; `False` se algo mudou."""
        ...

    def payment_event_transaction(self) -> AbstractAsyncContextManager[PaymentEventTransaction]: ...


class MuralRepository(Protocol):
    async def hall_of_fame(self) -> tuple[MuralEntry, ...]:
        """Todos os recados imortais visíveis: quem pagou pelo destaque nunca sai dele por falta de espaço."""
        ...

    async def common_entries(self, *, before: UUID | None, limit: int) -> tuple[MuralEntry, ...]: ...

    async def admin_entries(self, *, before: UUID | None, limit: int) -> tuple[AdminMuralEntry, ...]: ...

    async def set_hidden(self, entry_id: MuralEntryId, *, hidden: bool) -> AdminMuralEntry | None: ...


class AdminRepository(Protocol):
    async def summary(self) -> SalesSummary: ...

    async def list_orders(self, *, before: UUID | None, limit: int) -> tuple[Order, ...]: ...

    async def anonymize_order(self, order_id: OrderId, *, at: datetime) -> Order | None:
        """Apaga os dados pessoais e devolve o pedido como ficou.

        Um pedido `pending` volta intacto, e um já anonimizado conserva o instante original.
        """
        ...

    async def scrub(self) -> None:
        """Tira do arquivo do banco as sobras do que já foi apagado."""
        ...


class EmailOutbox(Protocol):
    async def due_emails(self, *, now: datetime, limit: int) -> tuple[OutboxEmail, ...]: ...

    async def is_pending(self, email_id: OutboxId) -> bool:
        """Diz se o e-mail ainda deve sair: não se já saiu, se falhou de vez ou se foi apagado com o pedido."""
        ...

    async def mark_sent(self, email_id: OutboxId, *, at: datetime) -> None: ...

    async def schedule_retry(self, email_id: OutboxId, *, next_attempt_at: datetime) -> None: ...

    async def mark_failed(self, email_id: OutboxId) -> None: ...


class OrderNotifier(Protocol):
    def notify(self, order_id: OrderId) -> None:
        """Acorda quem acompanha o pedido; o estado verdadeiro continua sendo o do banco."""
        ...


class Wakeable(Protocol):
    def wake(self) -> None: ...


class CardBrake(Protocol):
    """Pausa o cartão no site inteiro depois de muitas recusas em pouco tempo."""

    def start(self, client_ip: str) -> int | None:
        """Reserva a vaga de uma cobrança. Devolve os segundos de espera se o cartão está pausado, sem reservar."""
        ...

    def finish(self, client_ip: str, *, declined: bool) -> bool:
        """Devolve a vaga e conta a recusa. `True` se foi ela que acionou a pausa."""
        ...


class EmailComposer(Protocol):
    def compose(self, email: OutboxEmail, order: Order) -> EmailMessage | None:
        """Monta o e-mail na hora do envio; `None` quando não há para quem mandar."""
        ...
