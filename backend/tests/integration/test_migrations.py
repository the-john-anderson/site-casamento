"""Migrações do SQLite: a 0003 partindo de um banco antigo com dados, e o que acontece quando uma migração falha."""

import logging
import sqlite3
from contextlib import asynccontextmanager, closing
from decimal import Decimal
from typing import TYPE_CHECKING, Final
from uuid import UUID

import aiosqlite
import httpx
import pytest

from app.api.schemas import MuralView
from app.application.order_tokens import hash_token
from app.domain.errors import StorageError
from app.domain.models import EmailKind, ImmortalTier, OrderId, OrderStatus
from app.infra.db.database import Database
from app.infra.db.migrator import MIGRATIONS_DIR, migrate, set_pragma
from app.infra.db.rows import as_dicts, fetch_all
from app.infra.payments.mock import MockPaymentGateway
from tests.adversarial.support import MailRecorder, as_object, mail_worker
from tests.conftest import ADMIN_ASSERTION, build_world
from tests.factories import PaymentEventFactory

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator, Sequence
    from pathlib import Path

    from app.domain.models import Catalog, PaymentCapabilities

pytestmark = pytest.mark.anyio

type Row = dict[str, str | int | None]

FREE_MESSAGE, SILENT, HIDDEN_GOLD, PENDING_PIX, REFUNDED_CARD = (
    f"0198c0de-0000-7000-8000-00000000000{digit}" for digit in range(1, 6)
)
HIDDEN_GOLD_ENTRY: Final = "0198c0de-0000-7000-9000-000000000003"
RENAMED: Final = ("teclado-barulhento", "lava-loucas")
PAID_AT: Final = "2026-12-22T12:01:00+00:00"
CREATED_AT: Final = "2026-12-22T12:00:00+00:00"

_ORDER: Final[Row] = {
    "status": "paid",
    "charge_state": "created",
    "nickname": "Tia",
    "message": None,
    "immortal_tier": "none",
    "gifts_cents": 32000,
    "immortal_cents": 0,
    "method": "pix",
    "installments": 1,
    "payer_name": "Maria da Silva",
    "payer_email": "maria@example.com",
    "gateway_payment_id": None,
    "gateway_installment_id": None,
    "pix_qr_code": None,
    "pix_copy_paste": None,
    "pix_expires_at": None,
    "fingerprint": "assinatura",
    "created_at": CREATED_AT,
    "paid_at": PAID_AT,
}
_ORDERS: Final[tuple[Row, ...]] = (
    _ORDER | {"id": FREE_MESSAGE, "message": "Recado antigo de graça", "gateway_payment_id": "pay_1"},
    _ORDER | {"id": SILENT, "nickname": "Silencioso", "gateway_payment_id": "pay_2"},
    _ORDER
    | {"id": HIDDEN_GOLD, "nickname": "Tio", "message": "Imortal", "immortal_tier": "gold", "immortal_cents": 5000},
    _ORDER
    | {"id": PENDING_PIX, "status": "pending", "paid_at": None, "gateway_payment_id": "pay_4"}
    | {"pix_qr_code": "iVBORw0KGgo=", "pix_copy_paste": "00020126", "pix_expires_at": "2026-12-24T02:59:59+00:00"},
    _ORDER
    | {"id": REFUNDED_CARD, "status": "refunded", "method": "credit_card", "installments": 3}
    | {"gateway_payment_id": "pay_5", "gateway_installment_id": "ins_5", "message": "Estornado"},
)
_INSERT_ORDER: Final = (
    "INSERT INTO orders (id, status, charge_state, nickname, message, immortal_tier, gifts_cents, immortal_cents, "
    "method, installments, payer_name, payer_email, gateway_payment_id, gateway_installment_id, pix_qr_code, "
    "pix_copy_paste, pix_expires_at, idempotency_key, fingerprint, created_at, paid_at) VALUES (:id, :status, "
    ":charge_state, :nickname, :message, :immortal_tier, :gifts_cents, :immortal_cents, :method, :installments, "
    ":payer_name, :payer_email, :gateway_payment_id, :gateway_installment_id, :pix_qr_code, :pix_copy_paste, "
    ":pix_expires_at, 'chave-' || :id, :fingerprint, :created_at, :paid_at)"
)
_INSERT_LINE: Final = (
    "INSERT INTO order_lines (order_id, position, item_id, item_name, amount_cents, price_cents) "
    "VALUES (?, ?, ?, ?, ?, ?)"
)
_INSERT_EMAIL: Final = (
    "INSERT INTO email_outbox (id, order_id, kind, status, attempts, next_attempt_at, created_at, sent_at) "
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
)
_CHILDREN: Final = (
    (
        _INSERT_LINE,
        [
            *((order, 0, "sofa-soneca", "Sofá da Soneca Lendária", 20000, 320000) for order in (FREE_MESSAGE, SILENT)),
            *(
                (order, 1, "air-fryer", "Nome que já mudou no catálogo", 12000, 65000)
                for order in (FREE_MESSAGE, SILENT)
            ),
            *(
                (order, 0, "sofa-soneca", "Sofá da Soneca Lendária", 32000, 320000)
                for order in (PENDING_PIX, REFUNDED_CARD)
            ),
            (HIDDEN_GOLD, 0, "sofa-soneca", "Sofá da Soneca Lendária", 20000, 320000),
            *((HIDDEN_GOLD, 1 + index, item, "Nome antigo", 6000, 60000) for index, item in enumerate(RENAMED)),
        ],
    ),
    (
        "INSERT INTO mural_entries (id, order_id, hidden, published_at) VALUES (?, ?, ?, ?)",
        [
            ("0198c0de-0000-7000-9000-000000000001", FREE_MESSAGE, 0, PAID_AT),
            (HIDDEN_GOLD_ENTRY, HIDDEN_GOLD, 1, PAID_AT),
        ],
    ),
    (
        _INSERT_EMAIL,
        [
            (
                "0198c0de-0000-7000-a000-000000000001",
                FREE_MESSAGE,
                "guest_receipt",
                "pending",
                2,
                PAID_AT,
                PAID_AT,
                None,
            ),
            (
                "0198c0de-0000-7000-a000-000000000002",
                FREE_MESSAGE,
                "couple_alert",
                "sent",
                1,
                PAID_AT,
                PAID_AT,
                PAID_AT,
            ),
            ("0198c0de-0000-7000-a000-000000000003", SILENT, "guest_receipt", "failed", 9, PAID_AT, PAID_AT, None),
        ],
    ),
    (
        "INSERT INTO webhook_events (event_id, type, payment_id, received_at) VALUES (?, ?, ?, ?)",
        [("evt_1", "PAYMENT_CONFIRMED", "pay_1", PAID_AT), ("evt_2", "PAYMENT_CREATED", None, PAID_AT)],
    ),
)
_UNCHANGED: Final = (
    "SELECT * FROM order_lines ORDER BY order_id, position",
    "SELECT * FROM order_tokens ORDER BY order_id",
    "SELECT * FROM mural_entries ORDER BY id",
    "SELECT * FROM email_outbox ORDER BY id",
    "SELECT * FROM webhook_events ORDER BY event_id",
    "SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND sql IS NOT NULL ORDER BY name",
)


def _token(order_id: object) -> str:
    return f"credencial-{order_id}"


def _create_old_database(path: Path, *, version: int) -> None:
    """Um banco como o de antes dos recados pagos, com um pedido em cada situação que importa."""
    with closing(sqlite3.connect(path)) as connection:
        _ = connection.execute(
            "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL) STRICT"
        )
        for number in range(1, version + 1):
            (migration,) = MIGRATIONS_DIR.glob(f"{number:04}_*.sql")
            _ = connection.executescript(migration.read_text(encoding="utf-8"))
            _ = connection.execute("INSERT INTO schema_migrations VALUES (?, ?)", (number, CREATED_AT))
        _ = connection.execute("PRAGMA foreign_keys = ON")
        _ = connection.executemany(_INSERT_ORDER, _ORDERS)
        if version >= 2:
            _ = connection.execute("UPDATE orders SET charge_attempted_at = ? WHERE id = ?", (PAID_AT, PENDING_PIX))
        _ = connection.executemany(
            "INSERT INTO order_tokens (token_hash, order_id, created_at) VALUES (?, ?, ?)",
            [(hash_token(_token(order["id"])), order["id"], CREATED_AT) for order in _ORDERS],
        )
        for statement, rows in _CHILDREN:
            _ = connection.executemany(statement, rows)
        connection.commit()


def _read(path: Path, query: str) -> list[dict[str, object]]:
    with closing(sqlite3.connect(path)) as connection:
        connection.row_factory = sqlite3.Row
        return as_dicts(connection.execute(query))


@asynccontextmanager
async def _opened(path: Path) -> AsyncGenerator[Database]:
    database = Database(path)
    await database.open()
    try:
        yield database
    finally:
        await database.close()


@pytest.mark.parametrize("version", [1, 2])
async def test_every_old_row_survives_the_new_schema(
    tmp_path: Path, caplog: pytest.LogCaptureFixture, catalog: Catalog, version: int
) -> None:
    path = tmp_path / "pokemart.db"
    _create_old_database(path, version=version)
    children = [_read(path, query) for query in _UNCHANGED]
    new_names = {item.id: item.name for item in catalog.items if item.id in RENAMED}
    for line in children[0]:
        line["item_name"] = new_names.get(str(line["item_id"]), line["item_name"])
    orders = _read(path, "SELECT * FROM orders ORDER BY id")
    # A segunda abertura não acha nada a fazer.
    with caplog.at_level(logging.INFO):
        for _ in range(2):
            async with _opened(path) as database:
                assert await database.is_ready()
    applied = [vars(record)["version"] for record in caplog.records if record.message == "migration_applied"]
    assert applied == list(range(version + 1, 4))

    assert [_read(path, query) for query in _UNCHANGED] == children
    assert all(children)
    assert _read(path, "PRAGMA foreign_key_check") == []
    added = dict.fromkeys(("charge_attempted_at", "privacy_version", "privacy_accepted_at", "anonymized_at"))
    # Recado de graça vira o nível comum sem custo; apelido de quem não deixou recado não tem mais uso.
    changed = {
        FREE_MESSAGE: {"immortal_tier": "common"},
        SILENT: {"nickname": None},
        PENDING_PIX: {"nickname": None},
        REFUNDED_CARD: {"immortal_tier": "common"},
    }
    expected = [added | order | changed.get(str(order["id"]), {}) for order in orders]
    assert _read(path, "SELECT * FROM orders ORDER BY id") == expected


async def test_the_site_goes_on_from_an_old_database(
    tmp_path: Path, catalog: Catalog, capabilities: PaymentCapabilities
) -> None:
    path = tmp_path / "pokemart.db"
    _create_old_database(path, version=2)
    async with _opened(path) as database:
        world = build_world(database, catalog, MockPaymentGateway(capabilities))
        transport = httpx.ASGITransport(app=world.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            # A credencial de antes ainda acompanha o pedido.
            for order in _ORDERS:
                cookie = {"Cookie": f"order_token={_token(order['id'])}"}
                assert (await client.get(f"/api/orders/{order['id']}", headers=cookie)).status_code == 200
            mural = as_object(await client.get("/api/mural"))
            assert mural["hall_of_fame"] == []
            assert '"nickname":"Tia","message":"Recado antigo de graça"' in (await client.get("/api/mural")).text
            admin = {"Cf-Access-Jwt-Assertion": ADMIN_ASSERTION}
            moderation = (await client.get("/api/admin/mural", headers=admin)).text
            assert '"tier":"gold"' in moderation
            assert '"hidden":true' in moderation
            # O dourado de antes volta para o Hall da Fama quando deixa de estar oculto.
            shown = await client.patch(f"/api/admin/mural/{HIDDEN_GOLD_ENTRY}", json={"hidden": False}, headers=admin)
            assert shown.status_code == 200, shown.text
            hall = MuralView.model_validate_json((await client.get("/api/mural")).content).hall_of_fame
            assert [(entry.nickname, entry.message, entry.tier) for entry in hall] == [
                ("Tio", "Imortal", ImmortalTier.GOLD)
            ]

        free = await world.orders.get(OrderId(UUID(FREE_MESSAGE)))
        assert free is not None
        assert (free.immortal_tier, free.immortal_total) == (ImmortalTier.COMMON, Decimal("0.00"))
        # O Pix que estava em aberto é pago, e o recibo que estava na fila sai.
        paid = PaymentEventFactory.build(order_id=OrderId(UUID(PENDING_PIX)), value=Decimal("320.00"))
        assert await world.payment_events.handle(paid) is OrderStatus.PAID
        mail = MailRecorder()
        assert await mail_worker(world, mail).process_due() == 3
        kinds = [message.kind for message in mail.sent]
        assert sorted(kinds) == [EmailKind.COUPLE_ALERT, EmailKind.GUEST_RECEIPT, EmailKind.GUEST_RECEIPT]
        # Um pedido sem registro de aceite também pode ser anonimizado.
        erased = await world.admin.anonymize(OrderId(UUID(FREE_MESSAGE)))
        assert (erased.privacy_version, erased.payer_name, erased.message) == (None, None, None)
        assert b"Recado antigo" not in path.read_bytes()


async def test_a_broken_database_stops_the_startup_and_stays_as_it_was(tmp_path: Path) -> None:
    """Um item sem pedido é banco estragado: melhor não subir do que confirmar a migração e perder a pista."""
    path = tmp_path / "pokemart.db"
    _create_old_database(path, version=2)
    with closing(sqlite3.connect(path)) as connection:
        _ = connection.execute(_INSERT_LINE, ("pedido-que-sumiu", 0, "air-fryer", "Órfão", 100, 100))
        connection.commit()
    tables = ("SELECT * FROM schema_migrations", "SELECT * FROM orders", *_UNCHANGED)
    before = [_read(path, query) for query in tables]
    database = Database(path)
    with pytest.raises(StorageError, match="migração 3"):
        await database.open()
    assert not await database.is_ready()
    with pytest.raises(StorageError, match="fechado"):
        await database.scrub()
    assert [_read(path, query) for query in tables] == before


async def test_the_writer_is_ready_to_erase_for_good(database: Database) -> None:
    async with database.transaction() as writer:
        for setting, value in (("foreign_keys", 1), ("secure_delete", 1), ("temp_store", 2), ("synchronous", 2)):
            assert await fetch_all(writer, f"PRAGMA {setting}", {}) == [{setting: value}]


@pytest.fixture
async def blank(tmp_path: Path) -> AsyncGenerator[aiosqlite.Connection]:
    connection = await aiosqlite.connect(tmp_path / "vazio.db", isolation_level=None)
    connection.row_factory = sqlite3.Row
    await set_pragma(connection, "foreign_keys = ON")
    yield connection
    await connection.close()


def _migrations(folder: Path, files: dict[str, str]) -> Path:
    folder.mkdir(exist_ok=True)
    for name, sql in files.items():
        _ = (folder / name).write_text(sql, encoding="utf-8")
    return folder


async def _versions(connection: aiosqlite.Connection) -> Sequence[object]:
    rows = await fetch_all(connection, "SELECT version FROM schema_migrations ORDER BY version", {})
    return [row["version"] for row in rows]


@pytest.mark.parametrize("names", [("bad.sql",), ("0001_UM.sql",), ("0001_primeira.sql", "0001_segunda.sql")])
async def test_a_wrong_file_name_stops_the_startup(
    blank: aiosqlite.Connection, tmp_path: Path, names: tuple[str, ...]
) -> None:
    folder = _migrations(tmp_path / "migrations", dict.fromkeys(names, "CREATE TABLE feita (id TEXT) STRICT;"))
    with pytest.raises(StorageError, match="inválido ou repetido"):
        await migrate(blank, folder=folder)
    assert await _versions(blank) == []


@pytest.mark.parametrize(
    ("broken", "error"),
    [
        # Deixa um filho sem pai: com as chaves desligadas, só a conferência antes do COMMIT percebe.
        ("INSERT INTO parents VALUES ('p2'); DELETE FROM parents WHERE id = 'p1';", StorageError),
        ("INSERT INTO parents VALUES ('p2'); SELECT * FROM nao_existe;", sqlite3.OperationalError),
        ("INSERT INTO parents VALUES ('p2'); INSERT INTO parents VALUES ('p1');", sqlite3.IntegrityError),
    ],
)
async def test_a_failed_migration_changes_nothing_and_can_be_fixed(
    blank: aiosqlite.Connection, tmp_path: Path, broken: str, error: type[Exception]
) -> None:
    folder = _migrations(
        tmp_path / "migrations",
        {
            "0001_base.sql": "CREATE TABLE parents (id TEXT PRIMARY KEY) STRICT;\n"
            "CREATE TABLE children (parent_id TEXT NOT NULL REFERENCES parents (id) ON DELETE CASCADE) STRICT;\n"
            "INSERT INTO parents VALUES ('p1');\nINSERT INTO children VALUES ('p1');\n",
            "0002_broken.sql": broken,
        },
    )
    with pytest.raises(error):
        await migrate(blank, folder=folder)
    # A primeira ficou; a segunda foi desfeita por inteiro, e as chaves voltaram a valer.
    assert await _versions(blank) == [1]
    assert await fetch_all(blank, "SELECT id FROM parents", {}) == [{"id": "p1"}]
    assert await fetch_all(blank, "PRAGMA foreign_keys", {}) == [{"foreign_keys": 1}]
    assert not blank.in_transaction

    _ = _migrations(folder, {"0002_broken.sql": "INSERT INTO parents VALUES ('p2');"})
    await migrate(blank, folder=folder)
    assert await _versions(blank) == [1, 2]
    assert await fetch_all(blank, "SELECT count(*) AS n FROM children", {}) == [{"n": 1}]
    assert await fetch_all(blank, "PRAGMA foreign_keys", {}) == [{"foreign_keys": 1}]
