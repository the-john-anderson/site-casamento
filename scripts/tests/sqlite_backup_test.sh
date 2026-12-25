#!/bin/sh
# shellcheck shell=busybox
#
# Testa scripts/sqlite_backup.sh. Precisa do sqlite3; rode em um contêiner, a partir da raiz do repositório:
#
#   docker run --rm -v "$PWD/scripts:/scripts:ro" alpine:3.25.1 \
#     sh -c 'apk add --no-cache sqlite && /scripts/tests/sqlite_backup_test.sh'

set -euo pipefail

SCRIPT="$(dirname "$0")/../sqlite_backup.sh"
WORK="$(mktemp -d)"
looper=''
cleanup() {
  rm -f "$WORK/escrevendo"
  [ -z "$looper" ] || kill "$looper" 2>/dev/null || :
  rm -rf "$WORK"
}
trap cleanup EXIT

export DATABASE_PATH="$WORK/data/pokemart.db" BACKUP_DIR="$WORK/com espaço/backups"
mkdir "$WORK/data"

pass() { printf 'ok   %s\n' "$1"; }
die() {
  printf 'FALHOU %s\n' "$1" >&2
  exit 1
}
count() { find "$BACKUP_DIR" -name 'pokemart-*.db.gz' 2>/dev/null | wc -l; }
leftovers() { find "$BACKUP_DIR" -name '.tmp-*' 2>/dev/null | wc -l; }
newest() { find "$BACKUP_DIR" -name 'pokemart-*.db.gz' | sort | tail -n 1; }

# Primeiro início: banco ausente ou vazio.
status=0
"$SCRIPT" || status=$?
[ "$status" -eq 3 ] || die "banco ausente deveria sair com 3, saiu com $status"
[ ! -e "$DATABASE_PATH" ] || die "o backup criou um banco vazio"
pass "banco ausente"

# Disco quase cheio: melhor ficar sem a cópia de hoje do que travar o banco do site, que divide o mesmo disco.
sqlite3 "$DATABASE_PATH" 'CREATE TABLE cheio (id INTEGER);'
mkdir "$WORK/bin"
printf '%s\n' '#!/bin/sh' 'echo "Filesystem 1024-blocks Used Available Capacity Mounted on"' \
  'echo "/dev/x 100000 99000 1000 99% /"' >"$WORK/bin/df"
chmod +x "$WORK/bin/df"
status=0
PATH="$WORK/bin:$PATH" "$SCRIPT" 2>"$WORK/erro" || status=$?
[ "$status" -ne 0 ] || die "o backup começou sem espaço em disco"
grep -q 'espaço insuficiente' "$WORK/erro" || die "a falta de espaço não foi explicada"
[ "$(count)" -eq 0 ] && [ "$(leftovers)" -eq 0 ] || die "sobrou arquivo de um backup que nem começou"
rm "$DATABASE_PATH"
pass "disco quase cheio"

# Escrita contínua em WAL; cada transação grava duas linhas, então a contagem é sempre par num backup consistente.
sqlite3 "$DATABASE_PATH" 'PRAGMA journal_mode=WAL; CREATE TABLE t (id INTEGER PRIMARY KEY, body TEXT);' >/dev/null
touch "$WORK/escrevendo"
(
  while [ -e "$WORK/escrevendo" ]; do
    printf '%s\n' '.timeout 5000' 'BEGIN IMMEDIATE;' 'INSERT INTO t(body) VALUES (hex(randomblob(2000)));' \
      'INSERT INTO t(body) VALUES (hex(randomblob(2000)));' 'COMMIT;'
    sleep 0.002
  done | sqlite3 "$DATABASE_PATH"
) &
writer=$!
sleep 1
[ -s "$DATABASE_PATH-wal" ] || die "o teste não está em WAL"
before="$(sqlite3 "$DATABASE_PATH" '.timeout 5000' 'SELECT count(*) FROM t;')"
"$SCRIPT"
after="$(sqlite3 "$DATABASE_PATH" '.timeout 5000' 'SELECT count(*) FROM t;')"
[ "$after" -gt "$before" ] || die "não houve escrita durante o backup"
gzip -dc "$(newest)" >"$WORK/restaurado.db"
rows="$(sqlite3 "$WORK/restaurado.db" 'SELECT count(*) FROM t;')"
[ "$(sqlite3 "$WORK/restaurado.db" 'PRAGMA integrity_check;')" = "ok" ] || die "restauração corrompida"
if [ "$rows" -lt "$before" ] || [ "$rows" -gt "$after" ]; then die "linhas fora do esperado: $before $rows $after"; fi
[ $((rows % 2)) -eq 0 ] || die "transação pela metade no backup"
[ "$(leftovers)" -eq 0 ] || die "sobraram temporários"
pass "WAL com escrita durante o backup ($before <= $rows <= $after linhas)"
rm "$WORK/escrevendo"
wait "$writer"

[ "$(stat -c %a "$(newest)")" = "600" ] || die "permissão do backup não é 600"
[ "$(stat -c %a "$BACKUP_DIR")" = "700" ] || die "permissão do diretório não é 700"
pass "permissões"

# Escrita sem pausa num banco que se copia em muitos passos: o backup não pode recomeçar a cada escrita.
busy="$WORK/ocupado.db"
sqlite3 "$busy" 'PRAGMA journal_mode=WAL; CREATE TABLE t (id INTEGER PRIMARY KEY, body BLOB);' \
  'INSERT INTO t(body) SELECT randomblob(4000) FROM generate_series(1, 10000);' >/dev/null
touch "$WORK/escrevendo"
(while [ -e "$WORK/escrevendo" ]; do echo 'INSERT INTO t(body) VALUES (1);'; done | sqlite3 -cmd '.timeout 5000' "$busy") &
writer=$!
sleep 1
status=0
DATABASE_PATH="$busy" BACKUP_DIR="$WORK/ocupado" timeout 20 "$SCRIPT" >/dev/null || status=$?
rm "$WORK/escrevendo"
wait "$writer"
[ "$status" -eq 0 ] || die "o backup não terminou com o banco recebendo escritas (saiu com $status)"
rm -rf "$WORK/ocupado" "$busy"*
pass "escrita sem pausa"

# Retenção: 15 dias sai, 13 dias fica, arquivo alheio fica.
touch -d "@$(($(date +%s) - 15 * 86400))" "$BACKUP_DIR/pokemart-20000101T000000Z.db.gz" "$BACKUP_DIR/outro.gz"
touch -d "@$(($(date +%s) - 13 * 86400))" "$BACKUP_DIR/pokemart-20000103T000000Z.db.gz"
sleep 1
"$SCRIPT" >/dev/null
[ ! -e "$BACKUP_DIR/pokemart-20000101T000000Z.db.gz" ] || die "backup vencido não foi apagado"
[ -e "$BACKUP_DIR/pokemart-20000103T000000Z.db.gz" ] || die "backup dentro do prazo foi apagado"
[ -e "$BACKUP_DIR/outro.gz" ] || die "arquivo alheio foi apagado"
pass "retenção"

# Banco corrompido: falha, não publica e não apaga os antigos, nem os vencidos.
total="$(count)"
touch -d "@$(($(date +%s) - 15 * 86400))" "$BACKUP_DIR/pokemart-20000101T000000Z.db.gz"
printf 'isto não é um banco de dados, é só um texto comprido o bastante para parecer um arquivo' >"$WORK/ruim.db"
status=0
DATABASE_PATH="$WORK/ruim.db" "$SCRIPT" 2>/dev/null || status=$?
[ "$status" -eq 1 ] || die "banco corrompido deveria sair com 1, saiu com $status"
[ "$(count)" -eq $((total + 1)) ] || die "uma falha mexeu nos backups existentes"
[ "$(leftovers)" -eq 0 ] || die "a falha deixou temporários"
pass "banco corrompido"

# Páginas danificadas no meio do arquivo: o .backup copia, quem reprova é o integrity_check.
gzip -dc "$(newest)" >"$WORK/danificado.db"
dd if=/dev/urandom of="$WORK/danificado.db" bs=4096 seek=3 count=3 conv=notrunc 2>/dev/null
total="$(count)"
status=0
DATABASE_PATH="$WORK/danificado.db" "$SCRIPT" >"$WORK/log" 2>&1 || status=$?
[ "$status" -eq 1 ] || die "banco danificado deveria sair com 1, saiu com $status"
[ "$(count)" -eq "$total" ] || die "um backup danificado foi publicado"
pass "banco danificado ($(tail -n 1 "$WORK/log" | cut -d ' ' -f 3-))"

for bad in abc '' -1; do
  status=0
  BACKUP_RETRY_SECONDS="${bad:-x}" "$SCRIPT" 2>/dev/null || status=$?
  [ "$status" -eq 1 ] || die "configuração inválida aceita: $bad"
done
pass "configuração inválida"

# Modo contínuo: espera o banco nascer, repete no intervalo e encerra logo com SIGTERM.
rm -rf "$BACKUP_DIR"
mv "$DATABASE_PATH" "$WORK/guardado.db"
BACKUP_INTERVAL_SECONDS=2 BACKUP_RETRY_SECONDS=1 "$SCRIPT" >"$WORK/log" 2>&1 &
looper=$!
sleep 2
[ "$(count)" -eq 0 ] || die "backup sem banco"
mv "$WORK/guardado.db" "$DATABASE_PATH"
sleep 6
[ "$(count)" -ge 2 ] || die "o modo contínuo não repetiu o backup: $(cat "$WORK/log")"
start="$(date +%s)"
kill -TERM "$looper"
status=0
wait "$looper" || status=$?
looper=''
[ "$status" -eq 0 ] || die "SIGTERM deveria encerrar com 0, saiu com $status"
[ $(($(date +%s) - start)) -le 1 ] || die "demorou para encerrar"
pass "modo contínuo"

printf 'Todos os testes do backup passaram.\n'
