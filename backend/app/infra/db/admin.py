from typing import TYPE_CHECKING

from pydantic import BaseModel, ConfigDict, TypeAdapter

from app.domain.models import ItemTotal, Order, SalesSummary
from app.domain.money import from_cents
from app.infra.db.rows import fetch_all, fetch_orders

if TYPE_CHECKING:
    from uuid import UUID

    from app.infra.db.database import Database


class _TotalsRow(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    gifts_cents: int
    immortal_cents: int
    paid_orders: int
    pending_orders: int
    refunded_orders: int


class _ItemRow(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    item_id: str
    item_name: str
    total_cents: int
    contributions: int


_items: TypeAdapter[list[_ItemRow]] = TypeAdapter(list[_ItemRow])


class SqliteAdminRepository:
    def __init__(self, database: Database) -> None:
        self._database: Database = database

    async def summary(self) -> SalesSummary:
        async with self._database.read() as connection:
            totals_rows = await fetch_all(
                connection,
                "SELECT coalesce(sum(gifts_cents) FILTER (WHERE status = 'paid'), 0) AS gifts_cents, "
                "coalesce(sum(immortal_cents) FILTER (WHERE status = 'paid'), 0) AS immortal_cents, "
                "count(*) FILTER (WHERE status = 'paid') AS paid_orders, "
                "count(*) FILTER (WHERE status = 'pending') AS pending_orders, "
                "count(*) FILTER (WHERE status = 'refunded') AS refunded_orders FROM orders",
                {},
            )
            item_rows = await fetch_all(
                connection,
                "SELECT l.item_id, max(l.item_name) AS item_name, sum(l.amount_cents) AS total_cents, "
                "count(*) AS contributions FROM order_lines AS l JOIN orders AS o ON o.id = l.order_id "
                "WHERE o.status = 'paid' GROUP BY l.item_id ORDER BY total_cents DESC, l.item_id",
                {},
            )
        totals = _TotalsRow.model_validate(totals_rows[0])
        return SalesSummary(
            paid_total=from_cents(totals.gifts_cents + totals.immortal_cents),
            gifts_total=from_cents(totals.gifts_cents),
            immortal_total=from_cents(totals.immortal_cents),
            paid_orders=totals.paid_orders,
            pending_orders=totals.pending_orders,
            refunded_orders=totals.refunded_orders,
            items=tuple(
                ItemTotal(
                    item_id=row.item_id,
                    name=row.item_name,
                    total=from_cents(row.total_cents),
                    contributions=row.contributions,
                )
                for row in _items.validate_python(item_rows)
            ),
        )

    async def list_orders(self, *, before: UUID | None, limit: int) -> tuple[Order, ...]:
        async with self._database.read() as connection:
            return await fetch_orders(
                connection,
                "WHERE :before IS NULL OR id < :before ORDER BY id DESC LIMIT :n",
                {"before": str(before) if before else None, "n": limit},
            )
