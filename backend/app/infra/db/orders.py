"""Pedidos no SQLite, incluindo a transação única de cada evento de pagamento."""

from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Final
from uuid import UUID

from app.domain.models import (
    Charge,
    ChargeState,
    EmailKind,
    MuralEntryId,
    NewOrder,
    Order,
    OrderId,
    OrderStatus,
    OutboxId,
    PaymentEvent,
    Reservation,
    UnconfirmedOrder,
)
from app.domain.money import to_cents
from app.infra.db.rows import fetch_all, fetch_orders, timestamp

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator

    import aiosqlite

    from app.infra.db.database import Database


# Abas e navegadores em que um convidado repetiria o mesmo envio, com folga.
_MAX_TOKENS: Final = 10


class SqliteOrderRepository:
    """Quem tira o pedido da espera apaga o código Pix: são alguns kB que não servem para mais nada."""

    def __init__(self, database: Database) -> None:
        self._database: Database = database

    async def reserve(self, new_order: NewOrder) -> Reservation:
        key = str(new_order.idempotency_key)
        async with self._database.transaction() as connection:
            existing = await fetch_all(
                connection, "SELECT id, fingerprint FROM orders WHERE idempotency_key = :key", {"key": key}
            )
            if existing:
                orders = await fetch_orders(connection, "WHERE id = :id", {"id": str(existing[0]["id"])})
                return Reservation(order=orders[0], fingerprint=str(existing[0]["fingerprint"]), created=False)
            await _insert_order(connection, new_order)
            await _insert_token(connection, new_order.order.id, new_order.token_hash)
        return Reservation(order=new_order.order, fingerprint=new_order.fingerprint, created=True)

    async def add_token(self, order_id: OrderId, token_hash: str) -> None:
        async with self._database.transaction() as connection:
            await _insert_token(connection, order_id, token_hash)

    async def token_hashes(self, order_id: OrderId) -> tuple[str, ...]:
        async with self._database.read() as connection:
            rows = await fetch_all(
                connection, "SELECT token_hash FROM order_tokens WHERE order_id = :id", {"id": str(order_id)}
            )
        return tuple(str(row["token_hash"]) for row in rows)

    async def get(self, order_id: OrderId) -> Order | None:
        async with self._database.read() as connection:
            orders = await fetch_orders(connection, "WHERE id = :id", {"id": str(order_id)})
        return orders[0] if orders else None

    async def get_by_key(self, idempotency_key: UUID) -> Order | None:
        async with self._database.read() as connection:
            orders = await fetch_orders(connection, "WHERE idempotency_key = :key", {"key": str(idempotency_key)})
        return orders[0] if orders else None

    async def idempotency_key(self, order_id: OrderId) -> UUID | None:
        async with self._database.read() as connection:
            rows = await fetch_all(
                connection, "SELECT idempotency_key FROM orders WHERE id = :id", {"id": str(order_id)}
            )
        return UUID(str(rows[0]["idempotency_key"])) if rows else None

    async def get_status(self, order_id: OrderId) -> OrderStatus | None:
        async with self._database.read() as connection:
            rows = await fetch_all(connection, "SELECT status FROM orders WHERE id = :id", {"id": str(order_id)})
        return OrderStatus(str(rows[0]["status"])) if rows else None

    async def claim_charge(self, order_id: OrderId) -> bool:
        async with self._database.transaction() as connection:
            cursor = await connection.execute(
                "UPDATE orders SET charge_state = 'in_flight', charge_attempted_at = :now "
                "WHERE id = :id AND charge_state = 'not_charged' AND status = 'pending'",
                {"id": str(order_id), "now": timestamp(datetime.now(UTC))},
            )
            return cursor.rowcount == 1

    async def save_charge(self, order_id: OrderId, charge: Charge) -> None:
        """Não mexe no status: o webhook pode ter chegado antes desta resposta.

        Se o pedido foi pago ou anonimizado nesse meio-tempo, guarda só os identificadores, que servem à conciliação.
        """
        async with self._database.transaction() as connection:
            _ = await connection.execute(
                "UPDATE orders SET charge_state = 'created', gateway_payment_id = :payment_id, "
                "gateway_installment_id = :installment_id, "
                "pix_qr_code = CASE WHEN status = 'pending' AND anonymized_at IS NULL THEN :qr_code END, "
                "pix_copy_paste = CASE WHEN status = 'pending' AND anonymized_at IS NULL THEN :copy_paste END, "
                "pix_expires_at = CASE WHEN status = 'pending' AND anonymized_at IS NULL THEN :expires_at END "
                "WHERE id = :id",
                {
                    "id": str(order_id),
                    "payment_id": charge.payment_id,
                    "installment_id": charge.installment_id,
                    "qr_code": charge.pix.qr_code_base64 if charge.pix else None,
                    "copy_paste": charge.pix.copy_paste if charge.pix else None,
                    "expires_at": timestamp(charge.pix.expires_at) if charge.pix else None,
                },
            )

    async def set_charge_state(self, order_id: OrderId, state: ChargeState) -> None:
        async with self._database.transaction() as connection:
            _ = await connection.execute(
                "UPDATE orders SET charge_state = :state WHERE id = :id", {"id": str(order_id), "state": state.value}
            )

    async def mark_declined(self, order_id: OrderId) -> None:
        async with self._database.transaction() as connection:
            _ = await connection.execute(
                "UPDATE orders SET charge_state = 'not_charged', "
                "status = CASE status WHEN 'pending' THEN 'declined' ELSE status END, "
                "pix_qr_code = NULL, pix_copy_paste = NULL, pix_expires_at = NULL WHERE id = :id",
                {"id": str(order_id)},
            )

    async def unconfirmed_orders(self, *, attempted_before: datetime, limit: int) -> tuple[UnconfirmedOrder, ...]:
        async with self._database.read() as connection:
            rows = await fetch_all(
                connection,
                "SELECT id, idempotency_key FROM orders WHERE status = 'pending' AND charge_state <> 'created' "
                "AND coalesce(charge_attempted_at, created_at) < :before ORDER BY created_at LIMIT :n",
                {"before": timestamp(attempted_before), "n": limit},
            )
        return tuple(
            UnconfirmedOrder(id=OrderId(UUID(str(row["id"]))), idempotency_key=UUID(str(row["idempotency_key"])))
            for row in rows
        )

    async def delete_unpaid(self, *, created_before: datetime, limit: int) -> int:
        async with self._database.transaction() as connection:
            cursor = await connection.execute(
                "DELETE FROM orders WHERE id IN (SELECT id FROM orders WHERE status IN ('declined', 'expired') "
                "AND paid_at IS NULL AND created_at < :before ORDER BY created_at LIMIT :n)",
                {"before": timestamp(created_before), "n": limit},
            )
            return cursor.rowcount

    async def expire_unconfirmed(self, order_id: OrderId, *, attempted_before: datetime) -> bool:
        async with self._database.transaction() as connection:
            cursor = await connection.execute(
                "UPDATE orders SET status = 'expired', "
                "pix_qr_code = NULL, pix_copy_paste = NULL, pix_expires_at = NULL "
                "WHERE id = :id AND status = 'pending' AND charge_state <> 'created' "
                "AND coalesce(charge_attempted_at, created_at) < :before",
                {"id": str(order_id), "before": timestamp(attempted_before)},
            )
            return cursor.rowcount == 1

    @asynccontextmanager
    async def payment_event_transaction(self) -> AsyncGenerator[SqlitePaymentEventTransaction]:
        async with self._database.transaction() as connection:
            yield SqlitePaymentEventTransaction(connection)


class SqlitePaymentEventTransaction:
    def __init__(self, connection: aiosqlite.Connection) -> None:
        self._connection: aiosqlite.Connection = connection

    async def record_event(self, event: PaymentEvent, *, received_at: datetime) -> bool:
        cursor = await self._connection.execute(
            "INSERT INTO webhook_events (event_id, type, payment_id, received_at) "
            "VALUES (:id, :type, :payment_id, :at) ON CONFLICT (event_id) DO NOTHING",
            {
                "id": event.event_id,
                "type": event.type,
                "payment_id": event.payment_id,
                "at": timestamp(received_at),
            },
        )
        return cursor.rowcount == 1

    async def find_order(self, event: PaymentEvent) -> Order | None:
        lookups = (
            ("WHERE id = :value", str(event.order_id) if event.order_id else None),
            ("WHERE gateway_payment_id = :value LIMIT 1", event.payment_id),
            ("WHERE gateway_installment_id = :value LIMIT 1", event.installment_id),
        )
        for condition, value in lookups:
            if value is not None and (orders := await fetch_orders(self._connection, condition, {"value": value})):
                return orders[0]
        return None

    async def set_status(self, order_id: OrderId, status: OrderStatus, *, paid_at: datetime | None) -> None:
        _ = await self._connection.execute(
            "UPDATE orders SET status = :status, paid_at = coalesce(:paid_at, paid_at), "
            "pix_qr_code = NULL, pix_copy_paste = NULL, pix_expires_at = NULL WHERE id = :id",
            {"id": str(order_id), "status": status.value, "paid_at": timestamp(paid_at) if paid_at else None},
        )

    async def publish_mural_entry(self, entry_id: MuralEntryId, order_id: OrderId, *, at: datetime) -> None:
        _ = await self._connection.execute(
            "INSERT INTO mural_entries (id, order_id, published_at) VALUES (:id, :order_id, :at) "
            "ON CONFLICT (order_id) DO NOTHING",
            {"id": str(entry_id), "order_id": str(order_id), "at": timestamp(at)},
        )

    async def remove_mural_entry(self, order_id: OrderId) -> None:
        _ = await self._connection.execute("DELETE FROM mural_entries WHERE order_id = :id", {"id": str(order_id)})

    async def enqueue_email(self, email_id: OutboxId, order_id: OrderId, kind: EmailKind, *, at: datetime) -> None:
        _ = await self._connection.execute(
            "INSERT INTO email_outbox (id, order_id, kind, next_attempt_at, created_at) "
            "VALUES (:id, :order_id, :kind, :at, :at) ON CONFLICT (order_id, kind) DO NOTHING",
            {"id": str(email_id), "order_id": str(order_id), "kind": kind.value, "at": timestamp(at)},
        )


async def _insert_order(connection: aiosqlite.Connection, new_order: NewOrder) -> None:
    order = new_order.order
    _ = await connection.execute(
        "INSERT INTO orders (id, status, charge_state, nickname, message, immortal_tier, gifts_cents, immortal_cents, "
        "method, installments, payer_name, payer_email, idempotency_key, fingerprint, created_at, privacy_version, "
        "privacy_accepted_at) VALUES (:id, :status, :charge_state, :nickname, :message, :immortal_tier, :gifts_cents, "
        ":immortal_cents, :method, :installments, :payer_name, :payer_email, :idempotency_key, :fingerprint, "
        ":created_at, :privacy_version, :privacy_accepted_at)",
        {
            "id": str(order.id),
            "status": order.status.value,
            "charge_state": order.charge_state.value,
            "nickname": order.nickname,
            "message": order.message,
            "immortal_tier": order.immortal_tier.value,
            "gifts_cents": to_cents(order.gifts_total),
            "immortal_cents": to_cents(order.immortal_total),
            "method": order.method.value,
            "installments": order.installments,
            "payer_name": order.payer_name,
            "payer_email": order.payer_email,
            "idempotency_key": str(new_order.idempotency_key),
            "fingerprint": new_order.fingerprint,
            "created_at": timestamp(order.created_at),
            "privacy_version": order.privacy_version,
            "privacy_accepted_at": timestamp(order.privacy_accepted_at) if order.privacy_accepted_at else None,
        },
    )
    _ = await connection.executemany(
        "INSERT INTO order_lines (order_id, position, item_id, item_name, amount_cents, price_cents) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        [
            (str(order.id), position, line.item_id, line.name, to_cents(line.amount), to_cents(line.price))
            for position, line in enumerate(order.lines)
        ],
    )


async def _insert_token(connection: aiosqlite.Connection, order_id: OrderId, token_hash: str) -> None:
    """Um pedido anonimizado não volta a ter credencial de acompanhamento.

    Cada repetição do envio cria uma, e toda consulta ao pedido lê todas: só as mais novas ficam.
    """
    _ = await connection.execute(
        "INSERT INTO order_tokens (token_hash, order_id, created_at) "
        "SELECT :hash, id, :at FROM orders WHERE id = :order_id AND anonymized_at IS NULL",
        {"hash": token_hash, "order_id": str(order_id), "at": timestamp(datetime.now(UTC))},
    )
    _ = await connection.execute(
        "DELETE FROM order_tokens WHERE order_id = :order_id AND token_hash <> :hash AND token_hash NOT IN ("
        "SELECT token_hash FROM order_tokens WHERE order_id = :order_id AND token_hash <> :hash "
        "ORDER BY created_at DESC LIMIT :others)",
        {"hash": token_hash, "order_id": str(order_id), "others": _MAX_TOKENS - 1},
    )
