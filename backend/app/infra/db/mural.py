from typing import TYPE_CHECKING, Final

from pydantic import TypeAdapter

from app.domain.models import AdminMuralEntry, MuralEntry, MuralEntryId
from app.infra.db.rows import MuralRow, fetch_all

if TYPE_CHECKING:
    from uuid import UUID

    from app.infra.db.database import Database

_rows: TypeAdapter[list[MuralRow]] = TypeAdapter(list[MuralRow])

_SELECT: Final = """
    SELECT m.id, m.order_id, o.nickname, o.message, o.immortal_tier AS tier, m.published_at, m.hidden,
           (SELECT json_group_array(item_name) FROM
               (SELECT item_name FROM order_lines WHERE order_id = o.id ORDER BY position)) AS item_names
    FROM mural_entries AS m JOIN orders AS o ON o.id = m.order_id
"""
# O status é conferido de novo aqui: recado de pedido não pago nunca aparece, mesmo se sobrar uma linha.
_VISIBLE: Final = "WHERE m.hidden = 0 AND o.status = 'paid'"


class SqliteMuralRepository:
    def __init__(self, database: Database) -> None:
        self._database: Database = database

    async def hall_of_fame(self, *, limit: int) -> tuple[MuralEntry, ...]:
        condition = (
            f"{_VISIBLE} AND o.immortal_tier <> 'none' ORDER BY o.immortal_tier = 'legendary' DESC, m.id DESC LIMIT :n"
        )
        return _to_public(await self._fetch(condition, {"n": limit}))

    async def common_entries(self, *, before: UUID | None, limit: int) -> tuple[MuralEntry, ...]:
        condition = (
            f"{_VISIBLE} AND o.immortal_tier = 'none' "
            "AND (:before IS NULL OR m.id < :before) ORDER BY m.id DESC LIMIT :n"
        )
        return _to_public(await self._fetch(condition, {"before": str(before) if before else None, "n": limit}))

    async def admin_entries(self, *, before: UUID | None, limit: int) -> tuple[AdminMuralEntry, ...]:
        condition = "WHERE :before IS NULL OR m.id < :before ORDER BY m.id DESC LIMIT :n"
        return await self._fetch(condition, {"before": str(before) if before else None, "n": limit})

    async def set_hidden(self, entry_id: MuralEntryId, *, hidden: bool) -> AdminMuralEntry | None:
        async with self._database.transaction() as connection:
            _ = await connection.execute(
                "UPDATE mural_entries SET hidden = :hidden WHERE id = :id", {"id": str(entry_id), "hidden": int(hidden)}
            )
        entries = await self._fetch("WHERE m.id = :id", {"id": str(entry_id)})
        return entries[0] if entries else None

    async def _fetch(self, condition: str, params: dict[str, str | int | None]) -> tuple[AdminMuralEntry, ...]:
        async with self._database.read() as connection:
            rows = await fetch_all(connection, _SELECT + condition, params)
        return tuple(row.to_entry() for row in _rows.validate_python(rows))


def _to_public(entries: tuple[AdminMuralEntry, ...]) -> tuple[MuralEntry, ...]:
    return tuple(
        MuralEntry(
            id=entry.id,
            nickname=entry.nickname,
            message=entry.message,
            item_names=entry.item_names,
            tier=entry.tier,
            published_at=entry.published_at,
        )
        for entry in entries
    )
