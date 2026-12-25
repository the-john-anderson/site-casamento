#!/bin/sh
# shellcheck shell=busybox
#
# Backup seguro do SQLite com "sqlite3 .backup", que funciona com o site no ar e o banco em WAL.
# Copiar o arquivo .db com cp perderia o que ainda está no -wal.
#
# Requisitos: sqlite3 e gzip. Feito para o sh do Alpine (também roda em bash).
#
# Configuração por variáveis de ambiente:
#   DATABASE_PATH             banco de origem                       (padrão /data/pokemart.db)
#   BACKUP_DIR                destino dos backups                   (padrão /backups)
#   BACKUP_RETENTION_DAYS     dias que um backup é mantido          (padrão 14)
#   BACKUP_INTERVAL_SECONDS   intervalo no modo contínuo; 0 = roda uma vez e sai (padrão 0; diário = 86400)
#   BACKUP_RETRY_SECONDS      espera, no modo contínuo, se o banco não existe ou o backup falhou (padrão 60)
#
# Rode com o MESMO usuário (uid) do backend: o SQLite pode criar os arquivos -wal e -shm ao lado do banco, e o
# backend precisa conseguir escrever neles. Pelo mesmo motivo o volume do banco não pode ser somente leitura.
#
# Saída: 0 = backup feito; 3 = o banco ainda não existe; outro valor = falha. Uma falha nunca apaga backups antigos.
#
# Para restaurar, siga a seção "Restaurar" de docs/DEPLOY.md.

set -euo pipefail
umask 077

DATABASE_PATH="${DATABASE_PATH:-/data/pokemart.db}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_INTERVAL_SECONDS="${BACKUP_INTERVAL_SECONDS:-0}"
BACKUP_RETRY_SECONDS="${BACKUP_RETRY_SECONDS:-60}"
EXIT_NO_DATABASE=3

log() {
  printf '%s sqlite_backup: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1"
}

fail() {
  log "ERRO: $1" >&2
  exit 1
}

require_integer() {
  case "$2" in
    '' | *[!0-9]*) fail "$1 deve ser um número inteiro" ;;
  esac
}

backup_once() {
  if [ ! -s "$DATABASE_PATH" ]; then
    log "o banco $DATABASE_PATH ainda não existe"
    exit "$EXIT_NO_DATABASE"
  fi
  mkdir -p "$BACKUP_DIR"

  # Sobras de uma execução morta com SIGKILL.
  find "$BACKUP_DIR" -maxdepth 1 -type f -name '.tmp-*' -mmin +1440 -delete

  # O disco é o mesmo do banco em uso: sem lugar para a cópia, a versão compactada e uma folga, melhor não começar.
  needed="$(($(wc -c < "$DATABASE_PATH") * 3 / 1024 + 51200))"
  available="$(df -Pk "$BACKUP_DIR" | awk 'NR == 2 { print $4 }')"
  [ "$available" -gt "$needed" ] || fail "espaço insuficiente em $BACKUP_DIR: há $available kB e o backup pede $needed kB"

  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  temporary="$BACKUP_DIR/.tmp-$stamp-$$.db"
  target="$BACKUP_DIR/pokemart-$stamp.db.gz"
  trap 'rm -f "$temporary" "$temporary-wal" "$temporary-shm" "$temporary-journal" "$temporary.gz"' EXIT
  trap 'exit 143' TERM
  trap 'exit 130' INT

  # A leitura aberta congela o que será copiado. Sem ela, o .backup recomeça a cada escrita do site e, com escrita
  # contínua, não termina nunca. No WAL ela não bloqueia quem escreve.
  timeout 600 sqlite3 -bail "$DATABASE_PATH" '.timeout 30000' 'BEGIN;' 'SELECT count(*) FROM sqlite_schema;' \
    ".backup '$temporary'" >/dev/null || fail "sqlite3 .backup falhou"
  result="$(sqlite3 "$temporary" 'PRAGMA integrity_check;')" || fail "a cópia não pôde ser lida"
  [ "$result" = "ok" ] || fail "a cópia não passou no integrity_check"

  gzip "$temporary"
  gzip -t "$temporary.gz"
  mv "$temporary.gz" "$target"
  log "backup gravado em $target ($(wc -c < "$target") bytes)"

  # Só depois de um backup bom: se os backups pararem de funcionar, os antigos ficam.
  find "$BACKUP_DIR" -maxdepth 1 -type f -name 'pokemart-*.db.gz' \
    -mmin "+$((BACKUP_RETENTION_DAYS * 1440))" -delete
}

backup_loop() {
  child=''
  trap 'if [ -n "$child" ]; then kill "$child" 2>/dev/null || :; wait "$child" || :; fi; log "encerrado"; exit 0' TERM INT
  log "modo contínuo: a cada $BACKUP_INTERVAL_SECONDS s, retenção de $BACKUP_RETENTION_DAYS dias"
  while :; do
    # Processo separado para o "set -e" valer lá dentro mesmo com a falha tratada aqui.
    BACKUP_INTERVAL_SECONDS=0 "$0" &
    child=$!
    if wait "$child"; then
      pause="$BACKUP_INTERVAL_SECONDS"
    else
      pause="$BACKUP_RETRY_SECONDS"
      log "nova tentativa em $pause s"
    fi
    sleep "$pause" &
    child=$!
    wait "$child"
  done
}

require_integer BACKUP_RETENTION_DAYS "$BACKUP_RETENTION_DAYS"
require_integer BACKUP_INTERVAL_SECONDS "$BACKUP_INTERVAL_SECONDS"
require_integer BACKUP_RETRY_SECONDS "$BACKUP_RETRY_SECONDS"
case "$BACKUP_DIR" in
  *"'"*) fail "BACKUP_DIR não pode ter aspas simples" ;;
esac

if [ "$BACKUP_INTERVAL_SECONDS" -gt 0 ]; then
  backup_loop
else
  backup_once
fi
