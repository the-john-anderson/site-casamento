import asyncio
from typing import TYPE_CHECKING

import httpx
import pytest
from pydantic import TypeAdapter

from app.application.keyed_lock import KeyedLock
from app.domain.errors import StorageError
from app.infra.db.database import Database
from app.infra.db.rows import fetch_all
from tests.conftest import build_world

if TYPE_CHECKING:
    from pathlib import Path

    from app.domain.models import Catalog
    from tests.conftest import World

pytestmark = pytest.mark.anyio

_objects: TypeAdapter[dict[str, object]] = TypeAdapter(dict[str, object])


async def test_health_ready_and_catalog(client: httpx.AsyncClient, world: World) -> None:
    assert (await client.get("/api/health")).json() == {"status": "ok"}
    assert (await client.get("/api/ready")).json() == {"status": "ok"}
    catalog = await client.get("/api/catalog")
    assert '"max_order_total":"50000.00"' in catalog.text
    assert '"min_charge":"5.00"' in catalog.text
    assert '"max_installments":21,"max_installments_other_brands":12' in catalog.text
    assert catalog.headers["x-content-type-options"] == "nosniff"
    await world.database.close()
    assert (await client.get("/api/ready")).status_code == 503


async def test_unknown_routes_and_methods(client: httpx.AsyncClient) -> None:
    missing = await client.get("/api/nada")
    assert missing.status_code == 404
    assert missing.headers["content-type"] == "application/problem+json"
    assert set(_objects.validate_json(missing.content)) >= {
        "type",
        "title",
        "status",
        "detail",
        "instance",
        "request_id",
        "trace_id",
    }
    refused = await client.delete("/api/catalog")
    assert refused.status_code == 405
    assert refused.headers["allow"] == "GET"
    assert _objects.validate_json(refused.content)["type"] == "urn:pokemart:error:method-not-allowed"


async def test_internal_errors_reveal_nothing(client: httpx.AsyncClient, world: World) -> None:
    await world.database.close()
    response = await client.get("/api/mural")
    assert response.status_code == 500
    assert "banco" not in response.text
    assert response.headers["x-request-id"]
    assert response.headers["x-content-type-options"] == "nosniff"


async def test_openapi_describes_the_order_body(database: Database, catalog: Catalog, world: World) -> None:
    documented = build_world(database, catalog, world.gateway, docs_enabled=True)
    transport = httpx.ASGITransport(app=documented.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        document = await client.get("/api/openapi.json")
    assert '"$ref":"#/components/schemas/PlaceOrder"' in document.text
    assert "$defs" not in document.text
    for name in ("LineInput", "CardPayment", "HideEntry"):
        assert f'"{name}":' in document.text


async def _write_half_and_fail(database: Database) -> None:
    async with database.transaction() as connection:
        _ = await connection.execute("INSERT INTO webhook_events (event_id, type, received_at) VALUES ('a', 'b', 'c')")
        _ = await connection.execute("INSERT INTO orders (id) VALUES ('x')")


async def test_database_reopens_and_rolls_back(tmp_path: Path) -> None:
    path = tmp_path / "pasta" / "pokemart.db"
    for _ in range(2):
        database = Database(path)
        await database.open()
        assert await database.is_ready()
        with pytest.raises(StorageError):
            await _write_half_and_fail(database)
        async with database.read() as connection, connection.execute("SELECT * FROM webhook_events") as cursor:
            assert await cursor.fetchone() is None
        await database.close()


async def test_every_commit_reaches_the_disk(database: Database) -> None:
    """Em WAL, só o `synchronous = FULL` (2) garante o pagamento já confirmado ao Asaas depois de uma queda de luz."""
    async with database.transaction() as connection:
        assert await fetch_all(connection, "PRAGMA synchronous", {}) == [{"synchronous": 2}]


async def test_keyed_lock_serialises_only_the_same_key() -> None:
    locks: KeyedLock[str] = KeyedLock()
    running: list[str] = []

    async def work(key: str) -> None:
        async with locks.hold(key):
            assert key not in running
            running.append(key)
            await asyncio.sleep(0)
            running.remove(key)

    _ = await asyncio.gather(*(work(key) for key in "aabbab"))
    assert running == []
