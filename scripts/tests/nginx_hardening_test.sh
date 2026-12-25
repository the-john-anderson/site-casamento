#!/usr/bin/env bash
# Testa o endurecimento do nginx rodando em contêiner (logs sem PII/controles e 429 RFC 9457).
# Rode sempre DEPOIS da suíte E2E, porque o teste de burst esgota o limit_req do cliente local.
#
# Variáveis opcionais:
#   NGINX_BASE_URL   (padrão: http://127.0.0.1:8080)
#   COMPOSE_PROJECT  (padrão: vazio; passe pokemart-e2e para o ambiente de teste local)

set -euo pipefail

BASE_URL="${NGINX_BASE_URL:-http://127.0.0.1:8080}"
COMPOSE_ARGS=()
if [ -n "${COMPOSE_PROJECT:-}" ]; then
  COMPOSE_ARGS=(-p "$COMPOSE_PROJECT")
fi

WORK="$(mktemp -d)"
cleanup() {
  rm -rf "$WORK"
}
trap cleanup EXIT

pass() { printf 'ok   %s\n' "$1"; }
die() {
  printf 'FALHOU %s\n' "$1" >&2
  exit 1
}

START_TS="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
# Garante separação de 1s no filtro --since do docker.
sleep 1

# 1. Corpo acima do limite: 413 sem vazar query string nem IP do cliente no log.
head -c 40000 /dev/zero >"$WORK/grande"
status="$(curl --silent --output /dev/null --write-out '%{http_code}' \
  --data-binary "@$WORK/grande" "${BASE_URL}/api/orders?sonda=1")"
[ "$status" = "413" ] || die "corpo de 40 kB deveria responder 413, respondeu $status"
pass "413 em corpo acima do limite"

# 2. Achado #16: caminhos com controles DEL/C1, CPF ou acima de 160 caracteres viram "[oculto]" no log JSON.
LONG_PATH="$(printf 'a%.0s' {1..170})"
for probe in \
  '/%C2%9B2J.png' \
  '/%7Fcontrole.png' \
  '/api/52998224725' \
  '/api/529.982.247-25' \
  "/${LONG_PATH}.png"; do
  curl --silent --output /dev/null --path-as-is "${BASE_URL}${probe}" || :
done

# 3. Achado #6: burst acima de 100 em /api/health (isento no backend) cai no limit_req do nginx com 429 RFC 9457.
seq 1 130 | xargs -P 15 -I {} sh -c '
  out="$1/req-{}.txt"
  curl --silent --include --max-time 5 "$2/api/health" >"$out" 2>/dev/null || :
' _ "$WORK" "$BASE_URL"

found_429=""
for file in "$WORK"/req-*.txt; do
  IFS= read -r first_line <"$file" || first_line=""
  case "$first_line" in
    *" 429 "*)
      found_429="$file"
      break
      ;;
  esac
done
[ -n "$found_429" ] || die "burst de 130 requisições em /api/health não recebeu 429 do nginx"
grep -iq '^content-type: *application/problem+json' "$found_429" \
  || die "429 do nginx não veio como application/problem+json"
grep -iq '^retry-after: *5' "$found_429" \
  || die "429 do nginx não trouxe Retry-After: 5"
grep -q '"type":"urn:pokemart:error:rate-limited"' "$found_429" \
  || die "429 do nginx não trouxe o tipo RFC 9457 esperado"
pass "limit_req do nginx devolve 429 RFC 9457"

# Coleta logs do frontend após os testes e confere ausência de PII e controles de terminal.
docker compose "${COMPOSE_ARGS[@]}" logs --no-color --no-log-prefix --since "$START_TS" frontend >"$WORK/nginx.log"

grep -q '"status":413' "$WORK/nginx.log" || die "status 413 não apareceu no log do nginx"
if grep -Eq 'sonda=1|client: ' "$WORK/nginx.log"; then
  die "log do nginx vazou query string ou IP do cliente"
fi
if grep -Eq '52998224725|529\.982\.247-25|2J\.png|controle\.png|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' "$WORK/nginx.log"; then
  die "log do nginx vazou caminho proibido (CPF, controle ou longo demais)"
fi
hidden_count="$(grep -c '"path":"\[oculto\]"' "$WORK/nginx.log" || true)"
[ "$hidden_count" -ge 5 ] || die "esperava ao menos 5 ocorrências de \"path\":\"[oculto]\", achei $hidden_count"

# Confere que nenhuma linha JSON emitida tem byte de controle C0/DEL/C1.
python3 - "$WORK/nginx.log" <<'PY'
import json
import sys
from pathlib import Path

lines = Path(sys.argv[1]).read_text(encoding="utf-8").splitlines()
parsed = 0
for line in lines:
    if not line.startswith("{"):
        continue
    parsed += 1
    entry = json.loads(line)
    path = str(entry.get("path", ""))
    for ch in path:
        code = ord(ch)
        if code < 0x20 or 0x7F <= code <= 0x9F:
            raise SystemExit(f"FALHOU: byte de controle U+{code:04X} no path do log: {path!r}")
if parsed < 5:
    raise SystemExit(f"FALHOU: esperava linhas JSON no log de acesso, achei {parsed}")
PY
pass "log JSON do nginx oculta CPF, caminhos longos e controles DEL/C1"
