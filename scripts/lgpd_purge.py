# Copyright 2026 John e Laila
# /// script
# requires-python = ">=3.13"
# dependencies = []
# ///
"""Apaga os dados pessoais dos pedidos: os de um convidado (LGPD, art. 18) ou todos, no fim do prazo (arts. 15 e 16).

Só usa a biblioteca padrão e chega pela entrada padrão, então roda no container do backend, que é somente leitura.
No servidor, na pasta do projeto, com o site no ar:

    docker compose exec -T backend python - --dry-run < scripts/lgpd_purge.py
    docker compose exec -T backend python - < scripts/lgpd_purge.py
    docker compose exec -T backend python - --order CODIGO-DO-PEDIDO < scripts/lgpd_purge.py

Saem: nome, e-mail, apelido, recado, código Pix, assinatura do envio, entrada no mural, credencial de acompanhamento
e fila de e-mails. Ficam: presentes, valores, datas, aceite e códigos da cobrança no Asaas. É a mesma regra do botão
"Apagar dados pessoais" do painel, e vale também para pedidos que nunca foram pagos: sem dado pessoal, a linha que
sobra não identifica ninguém.

Rodar de novo é seguro. A saída não traz dado pessoal e pode ser guardada como registro do que foi feito.

Códigos de saída:
    0  feito, simulado ou nada a apagar
    1  erro no banco (a mensagem diz o que aconteceu com os dados)
    2  argumento inválido
    3  banco inexistente ou vazio
    4  expurgo geral antes do prazo, sem --force-before-deadline
    5  pedido não encontrado
    6  há pedido à espera de pagamento: com --order, nada mudou; no expurgo geral, só ele ficou de fora
"""

from __future__ import annotations

import argparse
import sqlite3
import sys
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Final, cast
from uuid import UUID

if TYPE_CHECKING:
    from collections.abc import Sequence

    type Row = tuple[object, ...]

# 180 dias depois da festa de 29/05/2027. É a data que /privacidade promete (frontend/src/app/core/legal/legal.ts).
RETENTION_DEADLINE: Final = date(2027, 11, 25)
# Horário de Brasília, sem horário de verão. A imagem do backend não traz a base de fusos.
BRASILIA: Final = timezone(timedelta(hours=-3))
EARLY_NOTICE: Final = f"O expurgo geral só é liberado a partir de {RETENTION_DEADLINE:%d/%m/%Y}."
DEFAULT_DATABASE: Final = Path("/data/pokemart.db")
BUSY_TIMEOUT_MS: Final = 30_000

EXIT_OK: Final = 0
EXIT_ERROR: Final = 1
EXIT_NO_DATABASE: Final = 3
EXIT_BEFORE_DEADLINE: Final = 4
EXIT_ORDER_NOT_FOUND: Final = 5
EXIT_PENDING: Final = 6

STATUS_LABELS: Final = {
    "paid": "pagos",
    "declined": "recusados",
    "expired": "expirados",
    "refunded": "estornados",
    "pending": "à espera de pagamento",
}

# Os pedidos alcançados por esta execução. Os já anonimizados entram para que nada ligado a eles sobre.
SELECT_TARGET: Final = """
CREATE TEMP TABLE target AS
SELECT id, status, anonymized_at IS NULL AS has_data
FROM orders
WHERE (:order_id IS NULL OR id = :order_id)
  AND (:include_pending OR status <> 'pending' OR anonymized_at IS NOT NULL)
"""
COUNT_BY_STATUS: Final = "SELECT status, count(*) FROM target WHERE has_data GROUP BY status ORDER BY status"
COUNT_RELATED: Final = """
SELECT
    (SELECT count(*) FROM target WHERE NOT has_data),
    (SELECT count(*) FROM orders WHERE :order_id IS NULL AND id NOT IN (SELECT id FROM target)),
    (SELECT count(*) FROM mural_entries WHERE order_id IN (SELECT id FROM target)),
    (SELECT count(*) FROM order_tokens WHERE order_id IN (SELECT id FROM target)),
    (SELECT count(*) FROM email_outbox WHERE order_id IN (SELECT id FROM target))
"""
ERASE: Final = (
    "DELETE FROM mural_entries WHERE order_id IN (SELECT id FROM target)",
    "DELETE FROM order_tokens WHERE order_id IN (SELECT id FROM target)",
    "DELETE FROM email_outbox WHERE order_id IN (SELECT id FROM target)",
    """
    UPDATE orders
    SET payer_name = NULL, payer_email = NULL, nickname = NULL, message = NULL, fingerprint = '',
        pix_qr_code = NULL, pix_copy_paste = NULL, pix_expires_at = NULL, anonymized_at = :now
    WHERE anonymized_at IS NULL AND id IN (SELECT id FROM target)
    """,
)


class PurgeError(Exception):
    """Falha prevista, com mensagem sem dado pessoal."""

    def __init__(self, message: str, exit_code: int = EXIT_ERROR) -> None:
        """Guarda o código de saída junto da mensagem."""
        super().__init__(message)
        self.exit_code: int = exit_code


class Arguments(argparse.Namespace):
    """Argumentos da linha de comando, com tipos."""

    db: Path = DEFAULT_DATABASE
    order: UUID | None = None
    dry_run: bool = False
    force_before_deadline: bool = False
    include_pending: bool = False


@dataclass(frozen=True, slots=True)
class Report:
    """O que foi apagado, ou seria na simulação. Só contagens."""

    by_status: dict[str, int]
    already_erased: int
    pending_left: int
    mural_entries: int
    order_tokens: int
    emails: int

    def lines(self) -> list[str]:
        """Uma contagem por linha, para ler no terminal e guardar."""
        details = ", ".join(f"{STATUS_LABELS.get(status, status)}: {total}" for status, total in self.by_status.items())
        return [
            f"  pedidos com dados pessoais: {sum(self.by_status.values())}" + (f" ({details})" if details else ""),
            f"  recados no mural: {self.mural_entries}",
            f"  credenciais de acompanhamento: {self.order_tokens}",
            f"  registros de e-mail: {self.emails}",
            f"  pedidos anonimizados antes: {self.already_erased}",
            f"  pedidos à espera de pagamento, mantidos: {self.pending_left}",
        ]


def fetch(connection: sqlite3.Connection, sql: str, parameters: dict[str, object] | None = None) -> list[Row]:
    """Executa e lê até o fim: um cursor aberto impediria o COMMIT e o VACUUM."""
    return cast("list[Row]", connection.execute(sql, parameters or {}).fetchall())


def as_count(value: object) -> int:
    """Estreita uma contagem lida do SQLite."""
    if not isinstance(value, int):
        message = "O banco devolveu uma contagem que não é número. Nada foi alterado."
        raise PurgeError(message)
    return value


def error_name(exc: Exception) -> str:
    """Só o nome do erro: a mensagem do SQLite pode trazer valores."""
    name: object = getattr(exc, "sqlite_errorname", None)
    return name if isinstance(name, str) else type(exc).__name__


def connect(path: Path) -> sqlite3.Connection:
    """Abre um banco que já existe. Nunca cria um novo."""
    if not path.is_file() or path.stat().st_size == 0:
        message = f"Banco inexistente ou vazio: {path}"
        raise PurgeError(message, EXIT_NO_DATABASE)
    # isolation_level=None: BEGIN e COMMIT são nossos.
    return sqlite3.connect(f"{path.resolve().as_uri()}?mode=rw", uri=True, isolation_level=None)


def prepare(connection: sqlite3.Connection) -> None:
    """Ajusta a conexão e confere se o banco tem as colunas que o expurgo usa."""
    for setting in (
        f"busy_timeout = {BUSY_TIMEOUT_MS}",
        "foreign_keys = ON",
        "secure_delete = ON",
        "temp_store = MEMORY",  # o /tmp do container tem só 16 MB
    ):
        _ = fetch(connection, f"PRAGMA {setting}")
    if not any(column[1] == "anonymized_at" for column in fetch(connection, "PRAGMA table_info(orders)")):
        message = "O banco ainda não tem a migração 0003. Suba antes a versão atual do site. Nada foi alterado."
        raise PurgeError(message)


def select_target(connection: sqlite3.Connection, args: Arguments) -> Report:
    """Marca os pedidos alcançados e conta o que há neles, sem alterar o banco."""
    order_id = None if args.order is None else str(args.order)
    parameters: dict[str, object] = {"order_id": order_id, "include_pending": args.include_pending}
    _ = fetch(connection, SELECT_TARGET, parameters)
    if order_id is not None and not fetch(connection, "SELECT 1 FROM target"):
        if fetch(connection, "SELECT 1 FROM orders WHERE id = :order_id", parameters):
            message = (
                "Este pedido ainda espera pagamento. Nada foi alterado. "
                "Tente de novo quando ele for pago, recusado ou vencer."
            )
            raise PurgeError(message, EXIT_PENDING)
        message = "Pedido não encontrado. Nada foi alterado. Confira o código."
        raise PurgeError(message, EXIT_ORDER_NOT_FOUND)
    already_erased, pending_left, mural_entries, order_tokens, emails = map(
        as_count, fetch(connection, COUNT_RELATED, parameters)[0]
    )
    return Report(
        by_status={str(status): as_count(total) for status, total in fetch(connection, COUNT_BY_STATUS)},
        already_erased=already_erased,
        pending_left=pending_left,
        mural_entries=mural_entries,
        order_tokens=order_tokens,
        emails=emails,
    )


def is_early(args: Arguments, moment: datetime) -> bool:
    """O prazo só limita o expurgo geral: o pedido de um convidado é atendido em qualquer data."""
    return args.order is None and moment.astimezone(BRASILIA).date() < RETENTION_DEADLINE


def purge(args: Arguments, moment: datetime) -> Report:
    """Apaga em uma transação só e depois limpa o arquivo. Na simulação, apenas conta."""
    if is_early(args, moment) and not args.dry_run and not args.force_before_deadline:
        message = f"{EARLY_NOTICE} Nada foi alterado. Para antecipar, use --force-before-deadline."
        raise PurgeError(message, EXIT_BEFORE_DEADLINE)
    with closing(connect(args.db)) as connection:
        prepare(connection)
        _ = fetch(connection, "BEGIN" if args.dry_run else "BEGIN IMMEDIATE")
        try:
            report = select_target(connection, args)
            if not args.dry_run:
                for statement in ERASE:
                    _ = fetch(connection, statement, {"now": moment.isoformat(timespec="microseconds")})
            _ = fetch(connection, "ROLLBACK" if args.dry_run else "COMMIT")
        except BaseException:
            if connection.in_transaction:
                _ = fetch(connection, "ROLLBACK")
            raise
        if not args.dry_run:
            clean_file(connection)
    return report


def clean_file(connection: sqlite3.Connection) -> None:
    """Tira do arquivo o que as tabelas já não mostram: páginas livres e o conteúdo antigo do -wal.

    Roda mesmo sem nada a apagar: o site deixa sobras, e uma execução anterior pode ter parado aqui.
    """
    try:
        # Antes também: se faltar memória para o VACUUM, pelo menos o WAL já não tem os dados apagados.
        _ = fetch(connection, "PRAGMA wal_checkpoint(TRUNCATE)")
        _ = fetch(connection, "VACUUM")
        reason = "banco em uso" if fetch(connection, "PRAGMA wal_checkpoint(TRUNCATE)")[0][0] else ""
    except sqlite3.Error as exc:
        reason = error_name(exc)
    if reason:
        message = (
            f"Os dados já saíram das tabelas, mas o arquivo do banco ainda pode ter restos deles ({reason}). "
            "Rode o mesmo comando de novo."
        )
        raise PurgeError(message)


def parse_arguments(argv: Sequence[str] | None) -> Arguments:
    """Lê a linha de comando."""
    parser = argparse.ArgumentParser(prog="lgpd_purge.py", description="Apaga os dados pessoais dos pedidos (LGPD).")
    _ = parser.add_argument("--db", type=Path, help=f"arquivo do SQLite (padrão: {DEFAULT_DATABASE})")
    _ = parser.add_argument("--order", type=UUID, metavar="CODIGO", help="só este pedido, em qualquer data")
    _ = parser.add_argument("--dry-run", action="store_true", help="só conta, sem alterar nada")
    _ = parser.add_argument(
        "--force-before-deadline",
        action="store_true",
        help=f"autoriza o expurgo geral antes de {RETENTION_DEADLINE:%d/%m/%Y}",
    )
    _ = parser.add_argument(
        "--include-pending",
        action="store_true",
        help="inclui pedidos à espera de pagamento: só para encerrar o site",
    )
    return parser.parse_args(argv, namespace=Arguments())


def main(argv: Sequence[str] | None = None, now: datetime | None = None) -> int:
    """Executa a linha de comando e devolve o código de saída."""
    args = parse_arguments(argv)
    moment = (now or datetime.now(UTC)).astimezone(UTC)
    try:
        report = purge(args, moment)
    except PurgeError as exc:
        _ = sys.stderr.write(f"lgpd_purge: {exc}\n")
        return exc.exit_code
    except (sqlite3.Error, OSError) as exc:
        _ = sys.stderr.write(f"lgpd_purge: erro no banco ({error_name(exc)}). Nada foi alterado.\n")
        return EXIT_ERROR

    scope = "todos os pedidos" if args.order is None else f"pedido {args.order}"
    result = "simulação, nada foi alterado" if args.dry_run else "dados pessoais apagados"
    lines = [f"{moment.isoformat(timespec='seconds')} lgpd_purge, {scope}: {result}", *report.lines()]
    if args.dry_run and is_early(args, moment):
        lines.append(EARLY_NOTICE)
    if report.pending_left:
        lines.append("Os pedidos à espera de pagamento ainda têm dados pessoais. Rode de novo quando terminarem.")
    _ = sys.stdout.write("\n".join(lines) + "\n")
    return EXIT_PENDING if report.pending_left and not args.dry_run else EXIT_OK


if __name__ == "__main__":
    raise SystemExit(main())
