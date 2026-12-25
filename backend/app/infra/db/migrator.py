"""Migrações do SQLite: cada arquivo em uma transação própria, registrado em `schema_migrations`."""

import logging
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Final

from app.domain.errors import StorageError
from app.infra.db.rows import fetch_all

if TYPE_CHECKING:
    import aiosqlite

logger = logging.getLogger(__name__)

MIGRATIONS_DIR: Final = Path(__file__).parent / "migrations"
_MIGRATION_NAME: Final = re.compile(r"(?P<version>\d{4})_[a-z0-9_]+\.sql")


async def set_pragma(connection: aiosqlite.Connection, setting: str) -> None:
    # Um cursor aberto com linhas por ler impede o COMMIT seguinte, então ele é fechado aqui.
    async with connection.execute(f"PRAGMA {setting}"):
        pass


async def migrate(connection: aiosqlite.Connection, folder: Path = MIGRATIONS_DIR) -> None:
    """Aplica o que falta, com as chaves estrangeiras desligadas.

    Refazer uma tabela pede DROP e RENAME, e com as chaves ligadas o DROP apagaria as filhas em cascata. O PRAGMA não
    muda dentro de uma transação, então ele fica em volta delas, e cada migração confere as chaves antes do COMMIT.
    """
    _ = await connection.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL) STRICT"
    )
    rows = await fetch_all(connection, "SELECT version FROM schema_migrations", {})
    pending = _pending(folder, applied={int(str(row["version"])) for row in rows})
    if not pending:
        return
    await set_pragma(connection, "foreign_keys = OFF")
    try:
        for version, sql in pending:
            await _apply(connection, version, sql)
    finally:
        await set_pragma(connection, "foreign_keys = ON")


def _pending(folder: Path, *, applied: set[int]) -> list[tuple[int, str]]:
    found: dict[int, str] = {}
    for path in sorted(folder.glob("*.sql")):
        match = _MIGRATION_NAME.fullmatch(path.name)
        if match is None or int(match["version"]) in found:
            message = f"migração com nome inválido ou repetido: {path.name}"
            raise StorageError(message)
        found[int(match["version"])] = path.read_text(encoding="utf-8")
    return [(version, sql) for version, sql in found.items() if version not in applied]


async def _apply(connection: aiosqlite.Connection, version: int, sql: str) -> None:
    try:
        # O executescript confirma qualquer transação aberta, então o BEGIN vai dentro do script.
        _ = await connection.executescript(f"BEGIN IMMEDIATE;\n{sql}")
        _ = await connection.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (:version, :at)",
            {"version": version, "at": datetime.now(UTC).isoformat()},
        )
        await _check_foreign_keys(connection, version)
        await connection.commit()
    except BaseException:
        await connection.rollback()
        raise
    logger.info("migration_applied", extra={"version": version})


async def _check_foreign_keys(connection: aiosqlite.Connection, version: int) -> None:
    if await fetch_all(connection, "PRAGMA foreign_key_check", {}):
        message = f"a migração {version} deixou linhas sem o pedido a que pertencem"
        raise StorageError(message)
