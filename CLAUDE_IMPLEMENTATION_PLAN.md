# Plano de Implementação — Poké Mart de Casamento (John & Laila • 29/05/2027)

> **Documento histórico.** Este é o plano da primeira versão do site. A reforma de dezembro de 2026 trocou várias peças
> descritas aqui: os vídeos e quadros WebP viraram um mundo desenhado em código, a trilha em arquivo virou um motor
> musical, o mural passou para antes da lojinha, o recado ficou opcional em três níveis pagos e a barra do topo deu lugar
> às pílulas. O estado atual está em [README.md](README.md), [docs/API_CONTRACT.md](docs/API_CONTRACT.md) e
> [docs/ASSETS.md](docs/ASSETS.md).

> **Instrução para o Claude Code:** Execute este plano de ponta a ponta criando o repositório no GitHub, infraestrutura, backend, frontend, suíte de testes adversariais, hooks locais e pipelines de CI/CD. **Não gere nem invente assets finais de arte, vídeo ou música:** utilize placeholders leves e determinísticos para que a aplicação funcione 100% de ponta a ponta. **Somente após concluir todas as etapas com o CI 100% verde**, encerre apresentando ao usuário o checklist final solicitando o envio das imagens, vídeos (Veo) e trilha chiptune gerados no Gemini.

---

## 1. Visão Geral do Produto e Regras de Negócio

- **Objetivo:** Site de lista de presentes simbólicos de casamento + mural público de recados para **John & Laila (29 de Maio de 2027)**. Sem RSVP e sem senha de acesso.
- **Direção de Arte:** **Pixel Art 16-bit** (mundo RPG clássico estilo Pokémon/Zelda) emoldurada por interface **Material Design 3 Expressive** (tokens CSS/Tailwind, formas expressivas, tipografia vibrante e física de mola com **Anime.js v5**).
- **Tom de Voz:** Abertura fofa em 3 atos → Lojinha **100% humorística e irreverente**.
- **Tela Inicial ("Press Start"):** Overlay de 1 toque (`▶ PRESS START`) que desbloqueia o áudio (Web Audio API + trilha chiptune em loop) e inicia a experiência.
- **Hero Cinematográfico (`scroll-world`):**
  - **3 Atos enxutos** controlados pela barra de rolagem / toque mobile:
    1. *Ato 1:* Os dois bonequinhos em pixel art se encontram.
    2. *Ato 2:* Momento fofo juntos / pedido de casamento.
    3. *Ato 3:* Altar revelando **"John & Laila • 29 de Maio de 2027"** abrindo caminho para a lojinha.
  - **Enquadramento:** 1 único conjunto em `16:9` com composição concentrada na **zona segura central** (tela cheia no desktop e crop lateral limpo no mobile).
  - **Performance 4G:** Carregamento progressivo (frame 0 imediato + sequência WebP renderizada em `<canvas>` **fora** do change detection do Angular) + botão discreto fixo **"Pular para a lojinha"**.
- **Áudio 16-bit:**
  - **SFX sintetizados via Web Audio API** (0 KB): clique retrô, moedinha cujo *pitch* sobe dinamicamente conforme o convidado arrasta o slider para valores maiores, som de adicionar à Mochila e fanfarra de *Level Up* no pagamento confirmado.
  - **BGM:** 1 arquivo leve de trilha chiptune 16-bit suave em loop + botão de mudo sempre visível.
- **Catálogo (`backend/data/catalog.json` versionado no Git):**
  - **12 a 16 itens simbólicos** distribuídos em **6 categorias irreverentes**:
    1. *Sala & Entretenimento*
    2. *Sobrevivência na Cozinha*
    3. *Quarto & Paz Conjugal*
    4. *Home Office & Nerdices*
    5. *Faxina & Sanidade Mental*
    6. *Lua de Mel & Missões Especiais*
  - Cada item exibe seu **valor cheio** (nunca expõe metas públicas nem totais arrecadados) e possui faixas de **legendas humorísticas reativas** conforme o percentual escolhido.
- **Conversão e Mochila:**
  - **Slider interativo (1% a 100%)** pré-ancorado em faixa intermediária confortável + 3 chips *Goldilocks* (*Cota Básica* / *⭐ Escolha do Povo* / *Modo Lendário*) + campo digitável livre.
  - **Sem mínimo artificial da loja:** aplica apenas o piso técnico retornado dinamicamente pelo adapter do `PaymentGateway` ativo.
  - **Overkill (>100%):** o campo digitável aceita valores acima de 100% do item, disparando uma piada secreta (*Modo Patrão / Overkill*).
  - **Mochila multi-item:** permite somar múltiplos itens num único pedido + **upsell leve** de 1 item barato e engraçado (R$ 30–R$ 50) antes de fechar o checkout.
- **Mural Público e "Recado Imortal":**
  - 1 recado por pedido na Mochila, publicado automaticamente **apenas após confirmação do webhook de pagamento**.
  - Exibe `Apelido + Itens escolhidos + Recado` — **nunca exibe valores em R$ nem percentuais**.
  - **Upgrade pago do recado principal do pedido** para a seção dedicada **Hall da Fama / Recados Imortais** acima do mural comum:
    - **+R$ 50,00:** *Recado Imortal Dourado* (destaque dourado fixo no Hall da Fama).
    - **+R$ 100,00:** *Modo Lendário* (borda animada / efeito holográfico).
  - Vendido na brincadeira como *"o recado que o admin não apaga"*, com filtro automático (limite de caracteres, sanitização XSS, bloqueio de links), aviso bem-humorado (*"Pode caprichar na humilhação pública dos noivos — só não escreva nada que exija advogado na segunda-feira."*) e **moderação preservada no `/admin`** (ocultar/reexibir).
- **Pagamentos (Asaas) e Privacidade:**
  - 100% via API (**Pix** e **Cartão de Crédito**) na conta MEI, com os noivos absorvendo 100% das taxas e parcelamento máximo sem juros aceito pela API (respeitando o piso técnico por parcela do gateway).
  - `AsaasPaymentGateway` deve enviar `"notificationDisabled": true` ao criar clientes (`/v3/customers`) para evitar cobrança de notificações nativas, suportar array `split` opcional (`walletId`) e validar `asaas-access-token` com idempotência por `event.id` / `payment.id`.
  - **Separação estrita de dados:** *Nome/Apelido público do mural* separado dos *Dados fiscais de pagamento* (Nome completo, CPF, E-mail). Dados fiscais nunca são expostos em APIs públicas nem em logs.
  - **Tela de sucesso em tempo real:** aguarda confirmação do webhook via SSE (com fallback de polling) e dispara a fanfarra de *Level Up*.
- **E-mails (Resend API):** Alerta instantâneo para John & Laila + recibo temático **"Nota Fiscal da Poké Mart"** para o convidado (com `MockEmailService` em dev/testes).
- **Painel `/admin`:** Totais reais, detalhamento de contribuições e botão ocultar/reexibir recados, protegido na borda por **Cloudflare Access (Zero Trust)** com validação de JWT (`Cf-Access-Jwt-Assertion`) no FastAPI.

---

## 2. Stack Tecnológica e Infraestrutura

| Camada | Tecnologia |
| :--- | :--- |
| **Backend** | Python **3.15** (`uv`), **FastAPI**, **Pydantic v2**, `pydantic-settings`, `structlog`, `httpx`, `aiosqlite` |
| **Banco de Dados** | **SQLite** em modo `WAL` + script/container de backup diário automático (`sqlite3 .backup`) |
| **Frontend** | **Angular 22** (Standalone, Signals, Zoneless, Prerender/SSR p/ Open Graph), TypeScript estrito, Tailwind/Tokens CSS **MD3 Expressive**, **Anime.js v5** |
| **Pagamentos & E-mail** | `PaymentGateway` (`MockPaymentGateway` + `AsaasPaymentGateway`) e `EmailService` (`MockEmailService` + `ResendEmailService`) |
| **Empacotamento** | **Docker** e **Docker Compose** (multi-stage, usuário não-root, imagens pinadas) |
| **Hospedagem & Borda** | **Microsoft Azure for Students** (Brazil South) + Domínio grátis 1 ano (GitHub Student Pack) + **Cloudflare** (DNS, CDN/Cache WebP, Tunnel, Zero Trust Access) |

---

## 3. Passo 0 — Repositório GitHub, Dependabot, Renovate e `AGENTS.md`

1. **Criar repositório no GitHub** (`gh repo create`) e ativar branch protection na `main` exigindo todos os checks do CI verdes.
2. **Criar `.github/dependabot.yml`** cobrindo `uv`/`pip` (`/backend`), `npm` (`/frontend`), `docker` (`/backend` e `/frontend`) e `github-actions` (`/`), com **`open-pull-requests-limit: 0`** nas atualizações de versão (delegadas ao Renovate) para manter ativos **apenas os alertas e PRs de security updates (CVE)** do Dependabot.
3. **Criar `renovate.json`** para atualizações de versão de todas as dependências, sempre para a versão estável mais recente e sem período de espera.
4. **GitHub Actions:** todas as actions em `.github/workflows/*.yml` **DEVEM** ser pinadas por **SHA completo de commit** (com comentário da versão) e validadas com `actionlint`.
5. **Criar `AGENTS.md` na raiz do repositório** com os guardrails invioláveis:
   - O **CI é o único gate inviolável**: agentes de IA **não podem** desabilitar regras de `ruff`, `basedpyright`/`pyright`, `ESLint`, `import-linter`, `Semgrep` ou enfraquecer testes/cobertura para fazer o build passar.
   - **Prioridade de Segurança:** PRs de segurança (Dependabot/CVE) de severidade **Alta** ou **Crítica** têm prioridade absoluta sobre as demais entregas.
   - Proibição de `Any` explícito, `# type: ignore` genérico, `except Exception` genérico, `eval`, `pickle`, `shell=True`, floats para dinheiro e datetimes naive.

---

## 4. Arquitetura de Pastas e Isolamento de Camadas

```text
.
├── AGENTS.md
├── CLAUDE_IMPLEMENTATION_PLAN.md
├── docker-compose.yml
├── renovate.json
├── .pre-commit-config.yaml
├── .github/
│   ├── dependabot.yml
│   └── workflows/
│       ├── ci-backend.yml
│       ├── ci-frontend.yml
│       └── security.yml
├── scripts/
│   ├── pixel_postprocess.py        # Pipeline FFmpeg + Pillow (quantização 16-bit + WebP)
│   └── sqlite_backup.sh            # Backup diário seguro via sqlite3 .backup
├── backend/
│   ├── .python-version             # 3.15 (fallback único autorizado: 3.13)
│   ├── pyproject.toml
│   ├── uv.lock
│   ├── Dockerfile
│   ├── data/
│   │   └── catalog.json            # 12–16 itens nas 6 categorias + faixas de humor + upsell
│   ├── app/
│   │   ├── domain/                 # ZERO imports de app.infra, fastapi, sqlalchemy, httpx
│   │   │   ├── models.py           # Value Objects, DTOs, Entities (Pydantic v2 strict/frozen)
│   │   │   ├── ports.py            # Protocols: PaymentGateway, EmailService, OrderRepository
│   │   │   ├── pricing.py          # Cálculos Decimal (percentuais, Overkill, Imortal, piso)
│   │   │   └── errors.py           # Exceções de domínio mapeadas para RFC 9457
│   │   ├── application/            # Casos de uso (checkout, webhook, mural, admin)
│   │   ├── infra/                  # config.py, logging.py, db/sqlite, payments/, email/, security/
│   │   └── api/                    # FastAPI routers, RFC 9457 handlers, middleware, SSE
│   └── tests/
│       ├── unit/
│       ├── integration/
│       ├── adversarial/            # Hypothesis, Schemathesis, IDOR, payloads, concorrência
│       └── factories.py            # Polyfactory
└── frontend/
    ├── package.json
    ├── tsconfig.json               # strict: true, strictTemplates: true
    ├── angular.json                # Zoneless + Prerender/SSR
    ├── eslint.config.js
    ├── .prettierrc
    ├── Dockerfile
    ├── public/assets/              # scroll-world/, sprites/, audio/ (placeholders)
    └── src/app/
        ├── core/                   # audio/ (Web Audio API + BGM), api/, state/ (Signals)
        ├── features/               # press-start/, scroll-world/, shop/, mochila/, mural/, admin/
        └── shared/                 # Componentes MD3 Expressive + diretivas Anime.js v5
```

---

## 5. Requisitos Estritos de Backend (Python 3.15 + FastAPI)

### 5.1. Ambiente Python & Supply Chain
- Executar `uv python pin 3.15`, commitar `.python-version` e `uv.lock`, e usar sempre `uv sync --locked` no CI e no Docker.
- **Verificação obrigatória de wheels `linux/amd64`:** confirmar disponibilidade de wheels `linux/amd64` de `pydantic-core`, `oracledb`, `asyncpg`/`psycopg`, `orjson`, `uvloop`, `httptools` (para as dependências usadas no projeto e compatibilidade de stack).
  - **Fallback único autorizado:** Python **3.13**.
  - **Vedado:** build free-threaded (`3.15t`) sem validação prévia e benchmark documentado.

### 5.2. Contratos e Validação em Runtime (Pydantic v2)
- `ConfigDict(extra="forbid", frozen=True, strict=True)` nos Value Objects e DTOs de domínio.
- Usar `Annotated`, `Enum`, `Literal` e `NewType` no lugar de `str`/`int` soltos.
- `pydantic-settings` validando toda a configuração no startup (**fail-fast**) com `SecretStr` para todos os segredos.
- `TypeAdapter` para JSON/payloads externos (`catalog.json`, Asaas, Resend) e `@validate_call` nas funções críticas.
- Datas sempre timezone-aware (`datetime.now(UTC)`), `Decimal` para dinheiro/taxas e **UUIDv7** para IDs ordenáveis.

### 5.3. Observabilidade e Erros Padronizados (RFC 9457)
- Erros da API em `application/problem+json` seguindo **RFC 9457** (`type`, `title`, `status`, `detail`, `instance`, `request_id`, `trace_id`).
- Logging estruturado em JSON via **`structlog`**, preservando `{ "ts", "request_id", "email", "method", "path", "status", "duration_ms" }` e adicionando `trace_id`, com **redação automática de PII** (CPF, cartão, tokens, segredos).

### 5.4. Análise Estática Estrita e Arquitetura (`pyproject.toml`)
- **Ruff:** `select = ["ALL"]` com ignores documentados; habilitar `FAST`, `S`, `ASYNC`, `TRY`, `BLE`, `DTZ`, `T20`, `PTH`, `ANN`, `PL`, `RUF` e limites `C901`, `PLR0912`, `PLR0915`. Proibir `Any` explícito, `except Exception` genérico, `eval`, `pickle` e `shell=True`.
- **basedpyright / pyright:** `typeCheckingMode = "strict"`, `enableTypeIgnoreComments = false`, `reportUnnecessaryTypeIgnoreComment = "error"`, `strictListInference = true`, `strictDictionaryInference = true`, `strictSetInference = true` (e `reportAny`, `reportExplicitAny`, `reportUnusedCallResult` no `basedpyright`).
- **Isolamento de camadas (`import-linter` ou `tach`):** impedir que `app.domain` importe `app.infra`/`fastapi`/`sqlalchemy` e que `hub_core` (se criado) importe `app`.
- **Higiene:** `deptry`, `vulture` e `slotscheck`.

### 5.5. Suíte de Testes Adversariais
- `pytest` + `anyio` + `httpx.AsyncClient(transport=ASGITransport(app=app))`, `pytest-randomly`, `pytest-timeout`, `pytest-xdist`, `--strict-markers --strict-config`, `filterwarnings = ["error"]`, `PYTHONDEVMODE=1`.
- **Ferramentas:** `Hypothesis`, `Schemathesis` (fuzzing do contrato OpenAPI), `Polyfactory`, `time-machine`, `respx` (mocks e fault injection), `Testcontainers` (opcional se houver módulo Postgres/Redis), `--cov-branch` + `diff-cover` e mutation testing (`mutmut`/`cosmic-ray` onde compatível).
- **Testes negativos obrigatórios:** IDOR/autorização entre setores (`/api/admin/*`), payloads gigantes, Unicode/XSS/links no recado, timeouts, falhas de dependências e concorrência de webhooks duplicados.

---

## 6. Requisitos Estritos de Frontend (Angular 22 + TypeScript)

- **Angular 22** (Standalone, Signals, Zoneless, Prerender/SSR na rota inicial para Open Graph no WhatsApp).
- **`tsconfig.json`:** `"strict": true` e `"angularCompilerOptions": { "strictTemplates": true }`, validando tipos com `tsc --noEmit` e templates com `ng build`.
- **ESLint + Prettier:** `typescript-eslint`, `@angular-eslint` e `@angular-eslint/template/accessibility`.
- **Engine `scroll-world`:** `requestAnimationFrame` + `<canvas>` com *lerp* fora do change detection do Angular, carregamento progressivo de WebP e respeito a `prefers-reduced-motion`.
- **MD3 Expressive + Anime.js v5:** tokens CSS/Tailwind expressivos + física de mola (*spring*) nos cards, slider, Mochila e Hall da Fama.

---

## 7. Hooks Locais, Segurança e CI/CD

- **Hooks locais:** `husky` + `lint-staged` (frontend: ESLint, Prettier, `tsc --noEmit`) e `pre-commit` (Python + repo: `ruff check --fix`, `ruff format`, `basedpyright`, `gitleaks`, `codespell`, `yamllint`, `actionlint`).
- **Segurança no CI (`.github/workflows/security.yml`):** `pip-audit`, `npm audit`, **Semgrep (OWASP)**, `gitleaks`, `actionlint` e `trivy image` nas imagens Docker.

---

## 8. Script de Pós-Processamento de Mídia (`scripts/pixel_postprocess.py`)

Implementar script Python + FFmpeg para receber os 3 vídeos `.mp4` (`16:9`) gerados no **Veo**, extrair 60–90 frames totais, aplicar quantização de paleta 16-bit + upscale *nearest-neighbor* e exportar `frontend/public/assets/scroll-world/frame_000.webp` ... `frame_NNN.webp` + `manifest.json`.

---

## 9. Protocolo de Encerramento (Solicitação dos Assets do Gemini)

**Somente após** todos os testes, linters, checagens de segurança no CI estarem **100% verdes** e o `docker-compose up` rodar de ponta a ponta com placeholders, o Claude Code **DEVE** finalizar solicitando ao usuário o envio dos assets finais gerados no Gemini:

1. **3 vídeos Veo (`16:9`, zona segura central)** dos 3 Atos (Encontro, Pedido, Altar "John & Laila • 29/05/2027") + comando pronto para rodar `scripts/pixel_postprocess.py`.
2. **Lista exata dos 12–16 sprites Pixel Art 16-bit** (nome do arquivo em `frontend/public/assets/sprites/*.webp`, dimensões e fundo transparente) correspondentes ao `catalog.json`.
3. **1 imagem Open Graph (`og-image.png`, `1200x630`)** em Pixel Art 16-bit para preview no WhatsApp.
4. **1 arquivo de áudio chiptune 16-bit suave em loop** (`frontend/public/assets/audio/bgm-pokemart.ogg`, ~30–60s).