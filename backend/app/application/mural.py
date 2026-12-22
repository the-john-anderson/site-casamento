from dataclasses import dataclass
from typing import TYPE_CHECKING, Final

from app.domain.errors import NotFoundError
from app.domain.models import AdminMuralEntry, MuralEntry, MuralEntryId

if TYPE_CHECKING:
    from uuid import UUID

    from app.domain.ports import MuralRepository

_HALL_OF_FAME_SIZE: Final = 50


@dataclass(frozen=True, slots=True)
class MuralPage:
    hall_of_fame: tuple[MuralEntry, ...]
    entries: tuple[MuralEntry, ...]
    next_before: UUID | None


@dataclass(frozen=True, slots=True)
class AdminMuralPage:
    entries: tuple[AdminMuralEntry, ...]
    next_before: UUID | None


class MuralService:
    def __init__(self, mural: MuralRepository) -> None:
        self._mural: MuralRepository = mural

    async def public_page(self, *, before: UUID | None, limit: int) -> MuralPage:
        hall = () if before else await self._mural.hall_of_fame(limit=_HALL_OF_FAME_SIZE)
        found = await self._mural.common_entries(before=before, limit=limit + 1)
        entries = found[:limit]
        return MuralPage(hall, entries, entries[-1].id if len(found) > limit else None)

    async def admin_page(self, *, before: UUID | None, limit: int) -> AdminMuralPage:
        found = await self._mural.admin_entries(before=before, limit=limit + 1)
        entries = found[:limit]
        return AdminMuralPage(entries, entries[-1].id if len(found) > limit else None)

    async def set_hidden(self, entry_id: UUID, *, hidden: bool) -> AdminMuralEntry:
        entry = await self._mural.set_hidden(MuralEntryId(entry_id), hidden=hidden)
        if entry is None:
            raise NotFoundError
        return entry
