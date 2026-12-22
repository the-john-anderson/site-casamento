# AGENTS.md — Guardrails invioláveis

Vale para qualquer agente de IA (e humano) que altere este repositório.

## 1. O CI é o único gate inviolável

- **Proibido** desabilitar, afrouxar ou contornar regras de `ruff`, `basedpyright`, `ESLint`, `import-linter`,
  `Semgrep`, `gitleaks`, `actionlint` ou `trivy` para fazer o build passar.
- **Proibido** remover, pular (`skip`/`xfail`) ou enfraquecer testes, asserções ou limites de cobertura.
- Se uma regra parece errada para um caso, corrija o código. Exceção só com justificativa escrita ao lado da
  regra no arquivo de configuração e aprovação humana no PR.
- Nunca usar `--no-verify`, `continue-on-error` ou `|| true` em checagens.

## 2. Prioridade de segurança

PRs de segurança (Dependabot/CVE) de severidade **Alta** ou **Crítica** têm prioridade absoluta sobre qualquer
outra entrega. Atualizações comuns de versão vêm do Renovate, sem período de espera.

## 3. Proibições de código

Backend (Python):

- `Any` explícito, `# type: ignore` genérico, `except Exception` genérico;
- `eval`, `exec`, `pickle`, `shell=True`;
- `float` para dinheiro: use `Decimal` no domínio, centavos inteiros no SQLite e string decimal no JSON;
- datetimes naive: use `datetime.now(UTC)`;
- `app.domain` importando `app.infra`, `app.api`, `app.application`, `fastapi`, `sqlalchemy` ou `httpx`.

Frontend (TypeScript):

- `any`, `@ts-ignore`, `innerHTML`/`bypassSecurityTrust*` com conteúdo de convidado;
- animação quadro a quadro dentro do change detection do Angular.

## 4. Privacidade

- CPF, número de cartão e CVV **nunca** são persistidos nem logados. Só transitam até o gateway.
- Nome completo e e-mail do pagador nunca aparecem em API pública.
- O mural público **nunca** expõe valores em R$ nem percentuais. O site nunca expõe metas nem totais.
- Segredos só em variáveis de ambiente, tipados como `SecretStr`.

## 5. Supply chain

- GitHub Actions pinadas por **SHA completo** com comentário da versão.
- Imagens Docker pinadas por tag e digest. `uv sync --locked` e `npm ci` sempre.
- Sempre a versão estável mais recente de tudo; só fique abaixo dela quando uma dependência exigir (ex.: Angular 22
  requer TypeScript < 6.1).
- Python 3.15 (fallback único: 3.13). Build free-threaded (`3.15t`) é vedado.

## 6. Contrato

`docs/API_CONTRACT.md` é a fonte da verdade entre backend e frontend. Mudou a API, mude o contrato no mesmo PR.

## Comandos

Backend (em `backend/`): `uv sync --locked`, `uv run ruff check .`, `uv run ruff format --check .`,
`uv run basedpyright`, `uv run lint-imports`, `uv run pytest`.

Frontend (em `frontend/`): `npm ci`, `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`,
`npm run build`, `npm run e2e`.
