"""Conexões SQLite: uma de escrita (transações em série) e uma só de leitura, em WAL."""

import asyncio
import logging
import re
import sqlite3
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Final

import aiosqlite

from app.domain.errors import StorageError
from app.infra.db.rows import fetch_all

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator

logger = logging.getLogger(__name__)

_MIGRATIONS_DIR: Final = Path(__file__).parent / "migrations"
_MIGRATION_NAME: Final = re.compile(r"(?P<version>\d{4})_[a-z0-9_]+\.sql")
_BUSY_TIMEOUT_MS: Final = 5000


class Database:
    def __init__(self, path: Path) -> None:
        self._path: Path = path
        self._writer: aiosqlite.Connection | None = None
        self._reader: aiosqlite.Connection | None = None
        self._write_lock: asyncio.Lock = asyncio.Lock()

    async def open(self) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        try:
            self._writer = await _connect(self._path)
            await _pragma(self._writer, "journal_mode = WAL")
            await _migrate(self._writer)
            self._reader = await _connect(self._path)
            await _pragma(self._reader, "query_only = ON")
        except BaseException:
            await self.close()
            raise

    async def close(self) -> None:
        connections = (self._reader, self._writer)
        self._reader = self._writer = None
        for connection in connections:
            if connection is not None:
                await connection.close()

    @asynccontextmanager
    async def transaction(self) -> AsyncGenerator[aiosqlite.Connection]:
        """Escrita com `BEGIN IMMEDIATE`: tudo ou nada, uma por vez."""
        connection = _require(self._writer)
        async with self._write_lock:
            try:
                _ = await connection.execute("BEGIN IMMEDIATE")
                yield connection
                await connection.commit()
            except sqlite3.Error as exc:
                await connection.rollback()
                raise _storage_error(exc) from exc
            except BaseException:
                await connection.rollback()
                raise

    @asynccontextmanager
    async def read(self) -> AsyncGenerator[aiosqlite.Connection]:
        connection = _require(self._reader)
        try:
            yield connection
        except sqlite3.Error as exc:
            raise _storage_error(exc) from exc

    async def is_ready(self) -> bool:
        try:
            async with self.read() as connection:
                return bool(await fetch_all(connection, "SELECT 1 FROM schema_migrations LIMIT 1", {}))
        except StorageError:
            return False


def _require(connection: aiosqlite.Connection | None) -> aiosqlite.Connection:
    if connection is None:
        message = "banco fechado"
        raise StorageError(message)
    return connection


def _storage_error(exc: sqlite3.Error) -> StorageError:
    # O nome do erro basta; a mensagem do SQLite pode conter valores.
    return StorageError(exc.sqlite_errorname if hasattr(exc, "sqlite_errorname") else type(exc).__name__)


async def _connect(path: Path) -> aiosqlite.Connection:
    # isolation_level=None: nós controlamos BEGIN/COMMIT, sem transações implícitas do módulo.
    connection = await aiosqlite.connect(path, isolation_level=None)
    connection.row_factory = sqlite3.Row
    # FULL: em WAL, o NORMAL pode perder em uma queda de luz um commit já confirmado ao Asaas.
    for pragma in ("foreign_keys = ON", f"busy_timeout = {_BUSY_TIMEOUT_MS}", "synchronous = FULL"):
        await _pragma(connection, pragma)
    return connection


async def _pragma(connection: aiosqlite.Connection, setting: str) -> None:
    # Um cursor aberto com linhas por ler impede o COMMIT seguinte, então ele é fechado aqui.
    async with connection.execute(f"PRAGMA {setting}"):
        pass


def _pending_migrations(applied: set[int]) -> list[tuple[int, str]]:
    found: dict[int, str] = {}
    for path in sorted(_MIGRATIONS_DIR.glob("*.sql")):
        match = _MIGRATION_NAME.fullmatch(path.name)
        if match is None or int(match["version"]) in found:
            message = f"migração com nome inválido ou repetido: {path.name}"
            raise StorageError(message)
        found[int(match["version"])] = path.read_text(encoding="utf-8")
    return [(version, sql) for version, sql in found.items() if version not in applied]


async def _migrate(connection: aiosqlite.Connection) -> None:
    _ = await connection.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL) STRICT"
    )
    rows = await fetch_all(connection, "SELECT version FROM schema_migrations", {})
    applied = {int(str(row["version"])) for row in rows}
    for version, sql in _pending_migrations(applied):
        now = datetime.now(UTC).isoformat()
        record = f"INSERT INTO schema_migrations (version, applied_at) VALUES ({version}, '{now}');"  # noqa: S608
        try:
            # O executescript confirma qualquer transação aberta, então BEGIN e COMMIT vão dentro do script.
            _ = await connection.executescript(f"BEGIN IMMEDIATE;\n{sql}\n{record}\nCOMMIT;")
        except sqlite3.Error:
            await connection.rollback()
            raise
        logger.info("migration_applied", extra={"version": version})
