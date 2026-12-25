import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

import { catalogJson } from '../src/app/testing/fixtures';

/** CPF e cartões de teste públicos, com dígitos verificadores válidos. */
export const CPF = '52998224725';
export const CARDS = {
  visa: '4111111111111111',
  mastercard: '5555555555554444',
  amex: '378282246310005',
  elo: '6362970000457013',
  hipercard: '6062825624254001',
  declined: '4000000000000002',
} as const;
/** Dados civis de todos os pagamentos dos testes: não podem aparecer em nenhuma tela pública. */
export const PAYER = {
  name: 'Maria Civil de Teste',
  email: 'maria.civil@example.com',
} as const;

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Erros do console, menos falha de rede da API: a fumaça vale com ou sem backend no ar. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.includes('/api/')) {
      errors.push(message.text());
    }
  });
  return errors;
}

export async function mockCatalog(page: Page): Promise<void> {
  await page.route('**/api/catalog', (route) => route.fulfill({ json: catalogJson }));
}

/** Sem violação do axe na página inteira ou só no trecho pedido. */
export async function expectAccessible(page: Page, include?: string): Promise<void> {
  const builder = new AxeBuilder({ page }).withTags(WCAG);
  const { violations } = await (
    include === undefined ? builder : builder.include(include)
  ).analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((n) => n.html) }))).toEqual([]);
}

export async function expectNoSideScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
}

export async function expectHealthy(page: Page): Promise<void> {
  await expectNoSideScroll(page);
  await expectAccessible(page);
}

export function gate(page: Page): Locator {
  return page.getByTestId('press-start');
}

export function startButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Clique aqui para começar' });
}

/** Entra como um convidado: abre a página e aperta PRESS START. */
export async function enter(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  // Antes da hidratação o botão existe, mas ainda não responde.
  await expect(startButton(page)).toBeEnabled();
  await startButton(page).click();
  await expect(gate(page)).toHaveCount(0);
}

export async function chooseItem(page: Page, name: string, amount?: string): Promise<void> {
  await page.getByRole('button', { name: `Quero dar ${name}` }).click();
  if (amount !== undefined) {
    await page.getByLabel('Quanto você quer dar?').fill(amount);
  }
  await page.getByTestId('confirm-item').click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

export async function openBag(page: Page): Promise<void> {
  await page.getByTestId('bag-pill').click();
  await expect(page.getByRole('heading', { name: 'Sua Mochila' })).toBeVisible();
}

/** Dados do pagador e aceite dos termos: o mínimo para pagar com Pix. */
export async function fillPayer(page: Page): Promise<void> {
  await page.getByLabel('Nome completo do pagador').fill(PAYER.name);
  await page.getByLabel('CPF').pressSequentially(CPF);
  await expect(page.getByLabel('CPF')).toHaveValue('529.982.247-25');
  await page.getByLabel('E-mail para o recibo').fill(PAYER.email);
  await page.getByTestId('accept-terms').check();
}

export async function fillCard(page: Page, number: string): Promise<void> {
  await page.getByLabel('Número do cartão').pressSequentially(number);
  await page.getByLabel('Nome impresso no cartão').fill('MARIA C TESTE');
  await page.getByLabel('Validade').pressSequentially('1240');
  await page.getByLabel('Código CVV').fill(number === CARDS.amex ? '1234' : '123');
  await page.getByLabel('CEP da fatura').pressSequentially('01310100');
  await page.getByLabel('Número do endereço').fill('100');
  await page.getByLabel('Telefone com DDD').pressSequentially('11999998888');
}

/** Pedido aberto → pagamento simulado → tela de confirmação. */
export async function confirmPayment(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/pedido\/[\da-f-]{36}$/);
  await page.getByRole('button', { name: 'Simular pagamento' }).click();
  await expect(page.getByRole('heading', { name: /Pagamento confirmado/ })).toBeVisible();
}

/** Texto que não se repete entre testes: todos escrevem no mesmo banco, ao mesmo tempo. */
export function unique(prefix: string): string {
  return `${prefix} ${crypto.randomUUID().slice(0, 8)}`;
}

/** Corpo de `POST /api/orders`, só com o que os testes conferem. */
export interface OrderBody {
  readonly immortal_tier: string;
  readonly message: string | null;
  readonly nickname: string | null;
  readonly privacy_version: string;
  readonly lines: readonly { readonly item_id: string; readonly amount: string }[];
  readonly payment: { readonly method: string; readonly installments?: number };
}

/** Clica em pagar e devolve o corpo que o navegador mandou. */
export async function pay(page: Page): Promise<OrderBody> {
  const sent = page.waitForRequest(
    (request) => request.method() === 'POST' && new URL(request.url()).pathname === '/api/orders',
  );
  await page.getByTestId('pay').click();
  return (await sent).postDataJSON() as OrderBody;
}

export function orderIdOf(page: Page): string {
  return new URL(page.url()).pathname.split('/').at(-1) ?? '';
}

export async function chooseCard(page: Page): Promise<void> {
  await page.getByRole('radio', { name: /^Cartão de crédito/ }).check();
  await expect(page.getByLabel('Número do cartão')).toBeVisible();
}

export type TierId = 'common' | 'gold' | 'legendary';
export const TIER_NAMES: Readonly<Record<TierId, string>> = {
  common: 'Recado Comum',
  gold: 'Recado Imortal Dourado',
  legendary: 'Modo Lendário',
};

/** Responde "Sim" à pergunta do recado, escolhe o nível e escreve. Sem apelido, deixa em branco. */
export async function writeMessage(
  page: Page,
  tier: TierId,
  message: string,
  nickname?: string,
): Promise<void> {
  await page.getByRole('radio', { name: /^Sim, quero deixar um recado/ }).check();
  await page.getByRole('radio', { name: new RegExp(`^${TIER_NAMES[tier]}`) }).check();
  await page.getByLabel('Seu recado').fill(message);
  if (nickname !== undefined) {
    await page.getByLabel('Seu nome ou apelido no mural (opcional)').fill(nickname);
  }
}

/** Do bloco de pagamento em diante, o texto é de banco: sem emoji, exclamação, gíria ou piada. */
export async function expectSerious(block: Locator): Promise<void> {
  await expect(block).toBeVisible();
  const text = await block.innerText();
  expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  expect(text).not.toContain('!');
  expect(text).not.toMatch(
    /zoeira|zoar|humilha|guerreiro|galera|patrão|lendári|imortal|treta|perrengue|fugiu|tropeç|vendedor|sobreviv|kkk|haha|(?<!\p{L})(tá|tô|pra|pro|cadê|eita|opa|ops|bora|grana)(?!\p{L})/iu,
  );
}

/** Guarda tudo que a página pede pela rede e escreve no console. */
export interface PageTrail {
  readonly urls: string[];
  readonly console: string[];
}

export function followPage(page: Page): PageTrail {
  const trail: PageTrail = { urls: [], console: [] };
  page.on('request', (request) => trail.urls.push(request.url()));
  page.on('framenavigated', (frame) => trail.urls.push(frame.url()));
  page.on('console', (message) => trail.console.push(message.text()));
  page.on('pageerror', (error) => trail.console.push(error.message));
  return trail;
}

/** CPF, cartão e contato do pagador, com e sem a máscara do campo, e também codificados na URL. */
const SECRETS: readonly RegExp[] = [
  /529\.?982\.?247-?25/,
  /4111[\s+-]?(?:%20)?1111/,
  /5555[\s+-]?(?:%20)?5555/,
  /\b123\b/,
  /\b12\/40\b/,
  /maria/i,
  /example\.com/i,
  /99999-?8888/,
  /01310-?100/,
];

/** Nada do pagamento pode sobrar no navegador: nem guardado, nem na URL, nem no console. */
export async function expectNoTrace(page: Page, trail: PageTrail): Promise<void> {
  const kept = await page.evaluate(async () => ({
    local: Object.entries(localStorage),
    session: Object.entries(sessionStorage),
    history: JSON.stringify(history.state),
    title: document.title,
    databases: (await indexedDB.databases()).map(({ name }) => name),
    caches: await caches.keys().catch(() => []),
  }));
  const cookies = await page.context().cookies();
  const text = JSON.stringify([kept, cookies, page.url(), trail]);
  for (const secret of SECRETS) {
    expect(text).not.toMatch(secret);
  }
  // Só as chaves descritas na Política de Privacidade: dado novo guardado precisa passar por lá.
  const known = [
    'pokemart.audio.mudo',
    'pokemart.audio.sem-musica',
    'pokemart.mochila',
    'pokemart.pedido',
    'pokemart.start',
    'pokemart.tentativa',
  ];
  const keys = [...kept.local, ...kept.session].map(([key]) => key);
  expect(keys.filter((key) => !known.includes(key))).toEqual([]);
  expect(kept.databases).toEqual([]);
  expect(kept.caches).toEqual([]);
}
