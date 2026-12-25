# Frontend — Poké Mart de Casamento

Angular 22 (standalone, signals, zoneless) pré-renderizado e servido como arquivos estáticos. As regras do
repositório estão em `../AGENTS.md` e o contrato da API em `../docs/API_CONTRACT.md`.

## Comandos

| Comando             | O que faz                                                                     |
| ------------------- | ----------------------------------------------------------------------------- |
| `npm ci`            | Instala pelo lockfile e ativa os hooks do Git                                 |
| `npm start`         | Desenvolvimento em `http://localhost:4200`, com `/api` indo para a porta 8000 |
| `npm run lint`      | ESLint, incluindo templates e acessibilidade                                  |
| `npm run format`    | Prettier (`format:check` só confere)                                          |
| `npm run typecheck` | `tsc --noEmit` do app, dos testes e do e2e                                    |
| `npm test`          | Vitest com cobertura mínima                                                   |
| `npm run build`     | Gera `dist/poke-mart/browser/`                                                |
| `npm run e2e`       | Playwright contra um site no ar                                               |

## Variáveis de ambiente

- `SITE_URL` (build): origem pública, sem caminho, como `https://exemplo.com`. `scripts/finalize-build.mjs`
  troca `https://example.invalid` por ela nas metatags Open Graph. O WhatsApp só mostra a prévia com a URL certa.
- `E2E_BASE_URL` (e2e): padrão `http://127.0.0.1:8080`.
- `CI`: usa o Chromium do Playwright no e2e e não instala hooks.

## Saída do build

`/`, `/lojinha` e `/mural` são pré-renderizados (`index.html` em cada pasta). As outras rotas (`/mochila`,
`/pedido/:id`, `/admin` e desconhecidas) usam `index.csr.html`. No nginx:
`try_files $uri $uri/index.html /index.csr.html`. O único script inline é o de `src/index.html`, que evita piscar a
tela PRESS START ao recarregar; `nginx/csp.mjs` o libera pelo hash. `'unsafe-inline'` só existe em `style-src`.

## Organização

- `src/styles/`: tokens (cor, forma, elevação, movimento), tema do Tailwind e utilitários pixel art.
- `src/app/core/`: dinheiro em centavos, cliente da API, acompanhamento de pedido, stores e áudio.
- `src/app/shared/`: componentes `pm-*` e diretivas de movimento. Importe de `shared/index.ts`.
- `src/app/shell/`: pílulas flutuantes e rodapé. `src/app/features/`: uma pasta por funcionalidade.

CPF, nome completo, e-mail e cartão nunca entram em store, `localStorage` ou log: vão do formulário direto para
`ApiClient.createOrder`.

## Hooks

O husky é o dono do `core.hooksPath`. `.husky/pre-commit` roda lint-staged e `tsc` quando há arquivos de
`frontend/` no commit e, em seguida, chama o `pre-commit` do repositório via `uvx`. Não rode `pre-commit install`.
