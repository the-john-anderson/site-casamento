# Poké Mart de Casamento

Lista de presentes simbólicos e mural de recados do casamento de **John & Laila, 29 de Maio de 2027**. A história dos
dois em três fases de pixel art, um mural sem filtro (quase), uma lojinha sem nenhuma seriedade e um pagamento por Pix ou
cartão com toda a seriedade do mundo.

## Rodar

Só precisa de Docker com Compose:

```bash
docker compose up --build
```

Abra <http://127.0.0.1:8080>. Pagamento e e-mail são simulados: dá para fazer um pedido inteiro sem nenhuma conta nem
chave. Para apagar tudo, inclusive o banco: `docker compose down --volumes`.

## Desenvolver

Requer [uv](https://docs.astral.sh/uv/), Node 26 (LTS) e Docker.

```bash
# API em http://127.0.0.1:8000
cd backend && uv sync --locked && uv run uvicorn app.main:app --reload

# Site em http://127.0.0.1:4200, com /api apontando para a API acima
cd frontend && npm ci && npm start
```

O `npm ci` instala os hooks do Git. Eles checam só os arquivos do commit e chamam o
[pre-commit](https://pre-commit.com) pelo `uvx`; não rode `pre-commit install`.

| Onde | Checagens |
| --- | --- |
| `backend/` | `uv run ruff check .` · `uv run ruff format --check .` · `uv run basedpyright` · `uv run lint-imports` · `uv run pytest` |
| `frontend/` | `npm run lint` · `npm run format:check` · `npm run typecheck` · `npm test` · `npm run build` |
| `frontend/`, com o Compose no ar | `npm run e2e` |
| `scripts/` | `uv run ruff check .` · `uv run ruff format --check .` · `uv run basedpyright` · `uv run pytest` |

## Onde fica cada coisa

| Caminho | Conteúdo |
| --- | --- |
| `backend/` | API em Python 3.15 e FastAPI, com SQLite. O catálogo é `backend/data/catalog.json` |
| `frontend/` | Site em Angular 22, estático, servido pelo nginx (`frontend/nginx/`) |
| `scripts/` | Prévia do WhatsApp, backup do banco e expurgo de dados pessoais |
| `docker-compose.yml` | Ambiente local, com mocks |
| `docker-compose.prod.yml` | Camada de produção: Cloudflare Tunnel, Asaas e Resend |

## Documentação

- [docs/DEPLOY.md](docs/DEPLOY.md): pôr no ar, do servidor ao primeiro Pix, e cuidar depois.
- [docs/ASSETS.md](docs/ASSETS.md): onde cada desenho, música e som é feito, e como mudar.
- [docs/LGPD_COMPLIANCE.md](docs/LGPD_COMPLIANCE.md): dados pessoais, prazos, pedidos de titulares e o que conferir antes de abrir.
- [docs/API_CONTRACT.md](docs/API_CONTRACT.md): contrato entre o site e a API.
- [AGENTS.md](AGENTS.md): regras para quem altera o código, pessoa ou IA.
