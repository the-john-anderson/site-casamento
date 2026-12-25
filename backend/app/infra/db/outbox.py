from datetime import datetime
from typing import TYPE_CHECKING
from uuid import UUID

from pydantic import BaseModel, ConfigDict, TypeAdapter

from app.domain.models import EmailKind, OrderId, OutboxEmail, OutboxId
from app.infra.db.rows import fetch_all, timestamp

if TYPE_CHECKING:
    from app.infra.db.database import Database


class _OutboxRow(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    order_id: UUID
    kind: EmailKind
    attempts: int
    created_at: datetime


_rows: TypeAdapter[list[_OutboxRow]] = TypeAdapter(list[_OutboxRow])


class SqliteEmailOutbox:
    def __init__(self, database: Database) -> None:
        self._database: Database = database

    async def due_emails(self, *, now: datetime, limit: int) -> tuple[OutboxEmail, ...]:
        async with self._database.read() as connection:
            rows = await fetch_all(
                connection,
                "SELECT id, order_id, kind, attempts, created_at FROM email_outbox "
                "WHERE status = 'pending' AND next_attempt_at <= :now ORDER BY next_attempt_at, id LIMIT :n",
                {"now": timestamp(now), "n": limit},
            )
        return tuple(
            OutboxEmail(
                id=OutboxId(row.id),
                order_id=OrderId(row.order_id),
                kind=row.kind,
                attempts=row.attempts,
                created_at=row.created_at,
            )
            for row in _rows.validate_python(rows)
        )

    async def is_pending(self, email_id: OutboxId) -> bool:
        async with self._database.read() as connection:
            rows = await fetch_all(
                connection,
                "SELECT 1 FROM email_outbox WHERE id = :id AND status = 'pending'",
                {"id": str(email_id)},
            )
        return bool(rows)

    async def mark_sent(self, email_id: OutboxId, *, at: datetime) -> None:
        await self._update("status = 'sent', attempts = attempts + 1, sent_at = :at", email_id, at=timestamp(at))

    async def schedule_retry(self, email_id: OutboxId, *, next_attempt_at: datetime) -> None:
        await self._update("attempts = attempts + 1, next_attempt_at = :at", email_id, at=timestamp(next_attempt_at))

    async def mark_failed(self, email_id: OutboxId) -> None:
        await self._update("status = 'failed', attempts = attempts + 1", email_id)

    async def _update(self, assignments: str, email_id: OutboxId, **params: str) -> None:
        # `assignments` é sempre um trecho fixo deste módulo.
        async with self._database.transaction() as connection:
            _ = await connection.execute(
                f"UPDATE email_outbox SET {assignments} WHERE id = :id",  # noqa: S608
                {"id": str(email_id), **params},
            )
