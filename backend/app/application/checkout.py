"""Fechar a Mochila: valida, grava o pedido e só então fala com o gateway."""

import hashlib
import hmac
import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Final
from uuid import UUID, uuid7

from app.application.keyed_lock import KeyedLock
from app.application.order_tokens import hash_token, new_token
from app.domain.errors import (
    DomainError,
    FieldError,
    IdempotencyConflictError,
    ImmortalNeedsMessageError,
    InvalidInputError,
    NotFoundError,
    PayerRejectedError,
    PaymentAmbiguousError,
    PaymentDeclinedError,
    PaymentUnavailableError,
    PrivacyOutdatedError,
    RateLimitedError,
    StorageError,
    TotalChangedError,
)
from app.domain.models import (
    PRIVACY_VERSION,
    CardPayment,
    Catalog,
    ChargeState,
    ImmortalTier,
    NewOrder,
    Order,
    OrderId,
    OrderStatus,
    PaymentMethod,
    PlaceOrder,
)
from app.domain.moderation import clean_message, clean_nickname
from app.domain.pricing import check_installments, check_total, price_lines, sum_lines

if TYPE_CHECKING:
    from decimal import Decimal

    from pydantic import SecretStr

    from app.domain.ports import CardBrake, OrderRepository, PaymentGateway

logger = logging.getLogger(__name__)

_FINGERPRINT_VERSION: Final = b"v2:"
_SWEEP_BATCH: Final = 50
_FORGET_BATCH: Final = 500
_CARDS_PAUSED: Final = (
    "Por segurança, o pagamento com cartão está suspenso por alguns minutos. "
    "Nada foi cobrado, e o Pix continua disponível."
)
_PIX_DECLINED: Final = "O banco não aceitou este pedido. Confira nome, CPF e e-mail e faça um novo pedido."
_NO_MESSAGE: Final = "Sem recado no mural, este campo precisa ficar vazio."


@dataclass(frozen=True, slots=True)
class OrderLimits:
    message_max_length: int
    nickname_max_length: int
    max_lines: int
    max_order_total: Decimal


@dataclass(frozen=True, slots=True)
class PlacedOrder:
    order: Order
    token: str


class CheckoutService:
    def __init__(
        self,
        *,
        catalog: Catalog,
        limits: OrderLimits,
        orders: OrderRepository,
        gateway: PaymentGateway,
        fingerprint_key: SecretStr,
        card_brake: CardBrake,
    ) -> None:
        self._catalog: Catalog = catalog
        self._limits: OrderLimits = limits
        self._orders: OrderRepository = orders
        self._gateway: PaymentGateway = gateway
        self._fingerprint_key: bytes = fingerprint_key.get_secret_value().encode()
        self._card_brake: CardBrake = card_brake
        self._locks: KeyedLock[UUID] = KeyedLock()

    async def place_order(self, command: PlaceOrder, *, idempotency_key: UUID, client_ip: str) -> PlacedOrder:
        order = self._build_order(command)
        token = new_token()
        fingerprint = self._fingerprint(command)
        async with self._locks.hold(idempotency_key):
            await self._refuse_stale_page(command, order.total, idempotency_key)
            reservation = await self._orders.reserve(
                NewOrder(
                    order=order,
                    idempotency_key=idempotency_key,
                    fingerprint=fingerprint,
                    token_hash=hash_token(token),
                )
            )
            if not hmac.compare_digest(reservation.fingerprint, fingerprint):
                raise IdempotencyConflictError
            if reservation.created:
                await self._charge(reservation.order, command, client_ip=client_ip)
            else:
                await self._resume(reservation.order, command, client_ip=client_ip)
                await self._orders.add_token(reservation.order.id, hash_token(token))
            return PlacedOrder(order=await self._reload(reservation.order.id), token=token)

    async def _refuse_stale_page(self, command: PlaceOrder, total: Decimal, idempotency_key: UUID) -> None:
        """Só cobra quem aceitou os textos vigentes e viu o valor de hoje.

        Um pedido que já pode ter sido cobrado volta mesmo assim: recusá-lo levaria o convidado a começar outro e pagar
        duas vezes.
        """
        if command.privacy_version != PRIVACY_VERSION:
            refusal: DomainError = PrivacyOutdatedError()
        elif command.expected_total not in {None, total}:
            refusal = TotalChangedError()
        else:
            return
        existing = await self._orders.get_by_key(idempotency_key)
        if existing is None or existing.is_known_uncharged:
            raise refusal

    def _build_order(self, command: PlaceOrder) -> Order:
        limits = self._limits
        if len(command.lines) > limits.max_lines:
            message = f"Cada pedido aceita até {limits.max_lines} presentes."
            raise InvalidInputError(errors=(FieldError("lines", message),))
        nickname, message = self._mural_texts(command)
        lines = price_lines(self._catalog, command.lines)
        gifts_total = sum_lines(lines)
        immortal_total = self._catalog.immortal_price(command.immortal_tier)
        total = gifts_total + immortal_total
        capabilities = self._gateway.capabilities
        check_total(total, capabilities=capabilities, max_total=limits.max_order_total)
        check_installments(total, command.payment, capabilities=capabilities)
        now = datetime.now(UTC)
        return Order(
            id=OrderId(uuid7()),
            status=OrderStatus.PENDING,
            charge_state=ChargeState.IN_FLIGHT,
            nickname=nickname,
            message=message,
            immortal_tier=command.immortal_tier,
            lines=lines,
            gifts_total=gifts_total,
            immortal_total=immortal_total,
            method=command.method,
            installments=command.installments,
            payer_name=command.payer.full_name,
            payer_email=command.payer.email,
            created_at=now,
            privacy_version=command.privacy_version,
            privacy_accepted_at=now,
        )

    def _mural_texts(self, command: PlaceOrder) -> tuple[str | None, str | None]:
        """Apelido e recado, já moderados. Sem recado não há o que moderar, e nada pode vir junto."""
        if command.immortal_tier is ImmortalTier.NONE:
            sent = (("message", command.message), ("nickname", command.nickname))
            errors = tuple(FieldError(field, _NO_MESSAGE) for field, text in sent if text is not None)
            if errors:
                raise InvalidInputError(errors=errors)
            return None, None
        if command.message is None:
            raise ImmortalNeedsMessageError
        message = clean_message(command.message, max_length=self._limits.message_max_length)
        if command.nickname is None:
            return None, message
        return clean_nickname(command.nickname, max_length=self._limits.nickname_max_length), message

    async def _charge(self, order: Order, command: PlaceOrder, *, client_ip: str) -> None:
        is_card = order.method is PaymentMethod.CREDIT_CARD
        if is_card and (wait := self._card_brake.start(client_ip)) is not None:
            await self._orders.set_charge_state(order.id, ChargeState.NOT_CHARGED)
            raise RateLimitedError(_CARDS_PAUSED, retry_after=wait, not_charged=True)
        declined = False
        try:
            charge = await self._gateway.create_charge(order, command, client_ip=client_ip)
        except PaymentDeclinedError as exc:
            # Dados do pagador recusados não dizem nada sobre o cartão.
            declined = not isinstance(exc, PayerRejectedError)
            await self._orders.mark_declined(order.id)
            raise
        except PaymentAmbiguousError:
            logger.warning("charge_ambiguous", extra={"order_id": str(order.id)})
            await self._orders.set_charge_state(order.id, ChargeState.AMBIGUOUS)
        except PaymentUnavailableError as exc:
            state = ChargeState.AMBIGUOUS if exc.charge_possible else ChargeState.NOT_CHARGED
            await self._orders.set_charge_state(order.id, state)
            exc.not_charged = (await self._reload(order.id)).is_known_uncharged
            raise
        else:
            await self._orders.save_charge(order.id, charge)
        finally:
            if is_card and self._card_brake.finish(client_ip, declined=declined):
                logger.error("card_brake_tripped")

    async def is_known_uncharged(self, idempotency_key: UUID) -> bool:
        """Diz se é certo que nenhum envio recebido com esta chave cobrou ou está cobrando. Na dúvida, `False`."""
        if self._locks.is_held(idempotency_key):
            return False
        async with self._locks.hold(idempotency_key):
            try:
                order = await self._orders.get_by_key(idempotency_key)
            except StorageError:
                return False
            return order is None or order.is_known_uncharged

    async def _resume(self, order: Order, command: PlaceOrder, *, client_ip: str) -> None:
        """Mesma chave de novo: devolve o que existe e só cobra se a tentativa anterior comprovadamente não cobrou."""
        if order.status is OrderStatus.DECLINED:
            raise PaymentDeclinedError(_PIX_DECLINED if order.method is PaymentMethod.PIX else None)
        if order.status is not OrderStatus.PENDING:
            return
        if order.charge_state is ChargeState.NOT_CHARGED:
            # O pedido guardado tem o preço de quando foi feito, que pode não ser mais o da tela.
            if command.expected_total not in {None, order.total}:
                raise TotalChangedError
            if await self._orders.claim_charge(order.id):
                await self._charge(order, command, client_ip=client_ip)
            return
        if order.charge_state is ChargeState.CREATED and not order.lacks_pix_code:
            return
        # Ambíguo, interrompido no meio (in_flight sem dono) ou Pix sem QR Code: só consulta, nunca cobra de novo.
        if not await self._reconcile(order) and order.charge_state is ChargeState.IN_FLIGHT:
            await self._orders.set_charge_state(order.id, ChargeState.AMBIGUOUS)

    async def recover_pix_code(self, order_id: OrderId) -> None:
        """Consulta de novo o Pix que ficou sem QR Code. Nunca cria cobrança."""
        key = await self._orders.idempotency_key(order_id)
        # Com a trava ocupada já há uma cobrança ou consulta deste pedido em andamento: entrar na fila só a alongaria.
        if key is None or self._locks.is_held(key):
            return
        async with self._locks.hold(key):
            order = await self._reload(order_id)
            if order.lacks_pix_code:
                _ = await self._reconcile(order)

    async def _reconcile(self, order: Order) -> bool:
        """Procura a cobrança no gateway pela referência do pedido e guarda o que achar."""
        charge = await self._gateway.find_charge(order)
        if charge is None:
            return False
        await self._orders.save_charge(order.id, charge)
        return True

    async def forget_unpaid(self, *, created_before: datetime) -> int:
        """Quem não pagou não tem recibo a guardar: sem isto, o banco e os backups cresceriam a cada tentativa."""
        return await self._orders.delete_unpaid(created_before=created_before, limit=_FORGET_BATCH)

    async def expire_unconfirmed(self, *, attempted_before: datetime) -> tuple[OrderId, ...]:
        """Expira pedidos pendentes que o gateway não conhece. Um webhook válido que chegue depois ainda vence."""
        expired: list[OrderId] = []
        for stale in await self._orders.unconfirmed_orders(attempted_before=attempted_before, limit=_SWEEP_BATCH):
            # A mesma trava do pedido: aqui nenhuma cobrança dele está em andamento.
            async with self._locks.hold(stale.idempotency_key):
                if await self._expire_if_unknown(await self._reload(stale.id), attempted_before=attempted_before):
                    expired.append(stale.id)
        return tuple(expired)

    async def _expire_if_unknown(self, order: Order, *, attempted_before: datetime) -> bool:
        if order.charge_state in {ChargeState.AMBIGUOUS, ChargeState.IN_FLIGHT}:
            try:
                if await self._reconcile(order):
                    return False
            except PaymentUnavailableError:
                logger.warning("reconciliation_postponed", extra={"order_id": str(order.id)})
                return False
        # A gravação confere o prazo de novo: a lista foi lida antes da trava e pode ter havido outra tentativa.
        return await self._orders.expire_unconfirmed(order.id, attempted_before=attempted_before)

    async def _reload(self, order_id: OrderId) -> Order:
        order = await self._orders.get(order_id)
        if order is None:
            raise NotFoundError
        return order

    def _fingerprint(self, command: PlaceOrder) -> str:
        """Reconhece a repetição do mesmo envio. Fica no banco, então nada sensível entra na conta.

        Nem como hash o CVV pode ser guardado depois da autorização (PCI DSS 3.3.1). Do cartão vão só os quatro
        últimos dígitos, que bastam para notar que a pessoa trocou de cartão. A versão dos termos e o total ficam de
        fora porque quem os preenche é a página: recarregada depois de uma mudança, ela manda outros com o mesmo pedido.
        """
        body = command.model_dump(
            exclude={
                "privacy_version": True,
                "expected_total": True,
                "payer": {"cpf"},
                "payment": {"card", "billing"},
            },
        )
        if isinstance(command.payment, CardPayment):
            body["card_last_digits"] = command.payment.card.number.get_secret_value()[-4:]
        canonical = json.dumps(body, sort_keys=True, ensure_ascii=False)
        message = _FINGERPRINT_VERSION + canonical.encode()
        return hmac.new(self._fingerprint_key, message, hashlib.sha256).hexdigest()
