"""Leitura do SQLite para o domínio. O Pydantic confere tudo o que sai do banco."""

import json
from collections.abc import Iterable, Mapping
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Annotated, Final
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Json, TypeAdapter

from app.domain.models import (
    ANONYMOUS_NICKNAME,
    AdminMuralEntry,
    ChargeState,
    ImmortalTier,
    MuralEntryId,
    Order,
    OrderId,
    OrderLine,
    OrderStatus,
    PaymentMethod,
    PixCode,
)
from app.domain.money import from_cents

if TYPE_CHECKING:
    import sqlite3

    import aiosqlite

type Params = Mapping[str, str | int | None]


class _Row(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, hide_input_in_errors=True)


class OrderRow(_Row):
    id: UUID
    status: OrderStatus
    charge_state: ChargeState
    nickname: str | None
    message: str | None
    immortal_tier: ImmortalTier
    gifts_cents: int
    immortal_cents: int
    method: PaymentMethod
    installments: int
    payer_name: str | None
    payer_email: str | None
    gateway_payment_id: str | None
    gateway_installment_id: str | None
    pix_qr_code: str | None
    pix_copy_paste: str | None
    pix_expires_at: datetime | None
    created_at: datetime
    paid_at: datetime | None
    privacy_version: str | None
    privacy_accepted_at: datetime | None
    anonymized_at: datetime | None

    def to_order(self, lines: tuple[OrderLine, ...]) -> Order:
        pix = None
        if self.pix_qr_code and self.pix_copy_paste and self.pix_expires_at:
            pix = PixCode(
                qr_code_base64=self.pix_qr_code, copy_paste=self.pix_copy_paste, expires_at=self.pix_expires_at
            )
        return Order(
            id=OrderId(self.id),
            status=self.status,
            charge_state=self.charge_state,
            nickname=self.nickname,
            message=self.message,
            immortal_tier=self.immortal_tier,
            lines=lines,
            gifts_total=from_cents(self.gifts_cents),
            immortal_total=from_cents(self.immortal_cents),
            method=self.method,
            installments=self.installments,
            payer_name=self.payer_name,
            payer_email=self.payer_email,
            gateway_payment_id=self.gateway_payment_id,
            gateway_installment_id=self.gateway_installment_id,
            pix=pix,
            created_at=self.created_at,
            paid_at=self.paid_at,
            privacy_version=self.privacy_version,
            privacy_accepted_at=self.privacy_accepted_at,
            anonymized_at=self.anonymized_at,
        )


class LineRow(_Row):
    order_id: UUID
    item_id: str
    item_name: str
    amount_cents: int
    price_cents: int

    def to_line(self) -> OrderLine:
        return OrderLine(
            item_id=self.item_id,
            name=self.item_name,
            amount=from_cents(self.amount_cents),
            price=from_cents(self.price_cents),
        )


class MuralRow(_Row):
    id: UUID
    order_id: UUID
    nickname: str | None
    message: str
    item_names: Annotated[tuple[str, ...], Json]
    tier: ImmortalTier
    published_at: datetime
    hidden: bool

    def to_entry(self) -> AdminMuralEntry:
        return AdminMuralEntry(
            id=MuralEntryId(self.id),
            order_id=OrderId(self.order_id),
            nickname=self.nickname or ANONYMOUS_NICKNAME,
            message=self.message,
            item_names=self.item_names,
            tier=self.tier,
            published_at=self.published_at,
            hidden=self.hidden,
        )


# As colunas saem do próprio modelo, então SELECT e validação não divergem.
_ORDER_COLUMNS: Final = ", ".join(OrderRow.model_fields)
_order_rows: TypeAdapter[list[OrderRow]] = TypeAdapter(list[OrderRow])
_line_rows: TypeAdapter[list[LineRow]] = TypeAdapter(list[LineRow])


def as_dicts(rows: Iterable[sqlite3.Row]) -> list[dict[str, object]]:
    return [dict(row) for row in rows]


def timestamp(value: datetime) -> str:
    """ISO 8601 em UTC com largura fixa, para que a ordem do texto seja a ordem do tempo."""
    return value.astimezone(UTC).isoformat(timespec="microseconds")


async def fetch_all(connection: aiosqlite.Connection, sql: str, params: Params) -> list[dict[str, object]]:
    """Executa e lê tudo de uma vez.

    A conexão de leitura é compartilhada: um cursor aberto entre os dois passos prenderia todos à foto antiga do
    banco, e um pedido recém-gravado pareceria não existir.
    """
    return as_dicts(await connection.execute_fetchall(sql, params))


async def fetch_orders(connection: aiosqlite.Connection, condition: str, params: Params) -> tuple[Order, ...]:
    """`condition` é sempre um trecho fixo do código; valores só entram por `params`."""
    found = await fetch_all(connection, f"SELECT {_ORDER_COLUMNS} FROM orders {condition}", params)  # noqa: S608
    rows = _order_rows.validate_python(found)
    lines: dict[UUID, list[OrderLine]] = {row.id: [] for row in rows}
    found_lines = await fetch_all(
        connection,
        "SELECT order_id, item_id, item_name, amount_cents, price_cents FROM order_lines "
        "WHERE order_id IN (SELECT value FROM json_each(:ids)) ORDER BY order_id, position",
        {"ids": json.dumps([str(row.id) for row in rows])},
    )
    for line in _line_rows.validate_python(found_lines):
        lines[line.order_id].append(line.to_line())
    return tuple(row.to_order(tuple(lines[row.id])) for row in rows)
