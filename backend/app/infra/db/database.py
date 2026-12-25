"""Conexões SQLite: uma de escrita (transações em série) e uma só de leitura, em WAL."""

import asyncio
import sqlite3
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING, Final

import aiosqlite

from app.domain.errors import StorageError
from app.infra.db.migrator import migrate, set_pragma
from app.infra.db.rows import fetch_all

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator
    from pathlib import Path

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
            # O que é apagado vira zeros no arquivo, e o VACUUM não deixa cópia do banco no disco temporário.
            for setting in ("journal_mode = WAL", "secure_delete = ON", "temp_store = MEMORY"):
                await set_pragma(self._writer, setting)
            await migrate(self._writer)
            self._reader = await _connect(self._path)
            await set_pragma(self._reader, "query_only = ON")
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

    async def scrub(self) -> None:
        """Tira do arquivo as sobras do que já foi apagado.

        O `secure_delete` zera as linhas apagadas, mas páginas antigas continuam no WAL, e o SQLite pode deixar
        cópias soltas ao redistribuir linhas entre páginas. O VACUUM reescreve só o que ainda existe. Como ele pode
        falhar por falta de memória, o WAL é esvaziado antes também.
        """
        connection = _require(self._writer)
        async with self._write_lock:
            try:
                _ = await fetch_all(connection, "PRAGMA wal_checkpoint(TRUNCATE)", {})
                _ = await connection.execute("VACUUM")
                rows = await fetch_all(connection, "PRAGMA wal_checkpoint(TRUNCATE)", {})
            except sqlite3.Error as exc:
                raise _storage_error(exc) from exc
        if rows[0]["busy"]:
            message = "o WAL ainda está em uso por outra leitura"
            raise StorageError(message)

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
    for setting in ("foreign_keys = ON", f"busy_timeout = {_BUSY_TIMEOUT_MS}", "synchronous = FULL"):
        await set_pragma(connection, setting)
    return connection
