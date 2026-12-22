import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** CPF e cartões de teste públicos, com dígitos verificadores válidos. */
const CPF = '52998224725';
const APPROVED_CARD = '4111111111111111';
const DECLINED_CARD = '4000000000000002';
const AMEX_CARD = '378282246310005';

async function expectHealthy(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((n) => n.html) }))).toEqual([]);
}

async function chooseItem(page: Page, name: string, amount?: string): Promise<void> {
  await page.getByRole('button', { name: `Quero dar ${name}` }).click();
  if (amount !== undefined) {
    await page.getByLabel('Quanto você quer dar?').fill(amount);
  }
  await page.getByTestId('confirm-item').click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

async function openBag(page: Page): Promise<void> {
  await page.getByRole('link', { name: /^Mochila/ }).click();
  await expect(page.getByRole('heading', { name: 'Sua Mochila' })).toBeVisible();
}

async function fillPeople(page: Page, nickname: string): Promise<void> {
  await page.getByLabel('Seu nome ou apelido').fill(nickname);
  await page.getByLabel('Nome completo de quem paga').fill('Maria de Teste');
  await page.getByLabel('CPF').pressSequentially(CPF);
  await expect(page.getByLabel('CPF')).toHaveValue('529.982.247-25');
  await page.getByLabel('E-mail').fill('maria@example.com');
}

async function fillCard(page: Page, number: string): Promise<void> {
  await page.getByLabel('Número do cartão').pressSequentially(number);
  await page.getByLabel('Nome impresso no cartão').fill('MARIA DE TESTE');
  await page.getByLabel('Validade').pressSequentially('1240');
  await page.getByLabel('CVV').fill('123');
  await page.getByLabel('CEP da fatura').pressSequentially('01310100');
  await page.getByRole('textbox', { name: 'Número', exact: true }).fill('100');
  await page.getByLabel('Telefone com DDD').pressSequentially('11999998888');
}

async function confirmPayment(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/pedido\/[\da-f-]{36}$/);
  await page.getByRole('button', { name: 'Simular pagamento' }).click();
  await expect(page.getByRole('heading', { name: /Level Up/ })).toBeVisible();
}

interface SentOrder {
  readonly key: string | undefined;
  readonly status: number;
  readonly orderId: unknown;
}

/** O servidor recebe todos os envios; o navegador só não fica sabendo do primeiro. */
async function loseFirstAnswer(page: Page): Promise<readonly SentOrder[]> {
  const sent: SentOrder[] = [];
  await page.route('**/api/orders', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { readonly id?: unknown };
    sent.push({
      key: route.request().headers()['idempotency-key'],
      status: response.status(),
      orderId: body.id,
    });
    await (sent.length === 1 ? route.abort('connectionreset') : route.fulfill({ response }));
  });
  return sent;
}

test.beforeEach(async ({ page }) => {
  await page.goto('/lojinha');
});

test('Pix do começo ao fim: slider, Mochila, QR Code, recarregar e Level Up', async ({ page }) => {
  await page.getByRole('button', { name: 'Quero dar Air Fryer Nível 100' }).click();
  const slider = page.getByRole('slider', { name: 'Parte do presente' });
  await expect(slider).toHaveAttribute('aria-valuetext', /R\$\s227,50, 35% do presente\. .+/);
  await expectHealthy(page);
  await slider.press('End');
  await expect(page.getByLabel('Quanto você quer dar?')).toHaveValue('650,00');
  await page.getByRole('button', { name: /Cota Básica/ }).click();
  await expect(slider).toHaveValue('10');
  await page.getByTestId('confirm-item').click();

  await openBag(page);
  await expect(page.getByTestId('bag-line')).toHaveCount(1);
  await page.getByRole('button', { name: 'Hoje não' }).click();
  await expect(page.getByTestId('upsell')).toBeHidden();

  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toBeFocused();
  await expectHealthy(page);

  await fillPeople(page, 'Tia do Pavê');
  await page.getByTestId('pay').click();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  await expect(page.getByTestId('pix-code')).not.toHaveValue('');
  await expectHealthy(page);

  await page.reload();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mochila, 1 presente' })).toBeVisible();
  await confirmPayment(page);
  await expect(page.getByRole('link', { name: 'Mochila, vazia' })).toBeVisible();
});

test('cartão aprovado em 3 vezes', async ({ page }) => {
  await chooseItem(page, 'Teclado Mecânico do Divórcio', '300');
  await openBag(page);
  await fillPeople(page, 'Primo do Churrasco');
  await page.getByText('Cartão de crédito').click();
  await fillCard(page, APPROVED_CARD);
  await page.getByLabel('Parcelas').selectOption('3');
  await expect(page.getByLabel('Parcelas')).toContainText('3x de R$\u00a0100,00 sem juros');
  await expectHealthy(page);
  await page.getByTestId('pay').click();
  await confirmPayment(page);
});

test('acima de 12x só com Visa ou Mastercard, e o Visa fecha em 21 vezes', async ({ page }) => {
  await chooseItem(page, 'Teclado Mecânico do Divórcio', '300');
  await openBag(page);
  await fillPeople(page, 'Tio Parcelado');
  await page.getByText('Cartão de crédito').click();
  const select = page.getByLabel('Parcelas');
  await expect(select.locator('optgroup')).toHaveAttribute('label', 'Só Visa e Mastercard');
  await select.selectOption('18');

  await page.getByLabel('Número do cartão').pressSequentially(AMEX_CARD);
  await expect(select).toHaveValue('12');
  await expect(select.locator('option')).toHaveCount(12);
  await expect(page.getByText('Trocamos 18x por 12x')).toBeVisible();
  await expectHealthy(page);

  await page.getByLabel('Número do cartão').fill('');
  await fillCard(page, APPROVED_CARD);
  await select.selectOption('21');
  await page.getByTestId('pay').click();
  await confirmPayment(page);
});

test('cartão fora do ar sem cobrar: o Pix segue direto, sem alarme', async ({ page }) => {
  const keys: (string | undefined)[] = [];
  await page.route('**/api/orders', async (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    if (keys.length > 1) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 503,
      contentType: 'application/problem+json',
      body: JSON.stringify({
        type: 'urn:pokemart:error:payment-unavailable',
        title: 'Pagamento indisponível',
        status: 503,
        detail: 'O caixa da lojinha está fora do ar.',
        instance: '/api/orders',
        request_id: 'e2e',
        trace_id: 'e2e',
        not_charged: true,
      }),
    });
  });
  await chooseItem(page, 'Jantar Chique com Porção Minúscula', '50');
  await openBag(page);
  await fillPeople(page, 'Tia Sem Susto');
  await page.getByText('Cartão de crédito').click();
  await fillCard(page, APPROVED_CARD);
  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toContainText('Nada foi cobrado');
  await page.getByRole('button', { name: 'Trocar para Pix' }).click();
  await expect(page.getByTestId('unresolved')).toBeHidden();
  await page.getByTestId('pay').click();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  expect(new Set(keys).size).toBe(2);
});

test('cartão recusado: nada se perde e dá para trocar por Pix', async ({ page }) => {
  await chooseItem(page, 'Jantar Chique com Porção Minúscula', '50');
  await openBag(page);
  await fillPeople(page, 'Tio do Zap');
  await page.getByText('Cartão de crédito').click();
  await fillCard(page, DECLINED_CARD);
  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toContainText('Nada foi cobrado');
  await expect(page.getByTestId('problems')).toBeFocused();
  await expect(page.getByTestId('problems')).toBeInViewport();
  await expect(page.getByLabel('Número do cartão')).toHaveValue('');
  await expect(page.getByTestId('bag-line')).toHaveCount(1);
  await page.getByRole('button', { name: 'Trocar para Pix' }).click();
  await page.getByTestId('pay').click();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
});

test('resposta perdida, página recarregada e os mesmos dados: um pedido só', async ({ page }) => {
  const sent = await loseFirstAnswer(page);
  await chooseItem(page, 'Teclado Mecânico do Divórcio', '300');
  await openBag(page);
  await fillPeople(page, 'Madrinha Apressada');
  await page.getByText('Cartão de crédito').click();
  await fillCard(page, APPROVED_CARD);
  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toContainText('não cobra duas vezes');

  await page.reload();
  await expect(page.getByTestId('unresolved')).toContainText('Ela pode ter sido cobrada');
  await expectHealthy(page);
  await fillPeople(page, 'Madrinha Apressada');
  await page.getByText('Cartão de crédito').click();
  await fillCard(page, APPROVED_CARD);
  await page.getByTestId('pay').click();
  await expect(page).toHaveURL(/\/pedido\/[\da-f-]{36}$/);

  expect(sent).toHaveLength(2);
  expect(sent.map(({ status }) => status)).toEqual([201, 201]);
  expect(new Set(sent.map(({ key }) => key)).size).toBe(1);
  expect(new Set(sent.map(({ orderId }) => orderId)).size).toBe(1);
  expect(page.url()).toContain(String(sent[0]?.orderId));
});

test('resposta perdida e outros dados: só cobra de novo com escolha explícita', async ({
  page,
}) => {
  const sent = await loseFirstAnswer(page);
  await chooseItem(page, 'Jantar Chique com Porção Minúscula', '50');
  await openBag(page);
  await fillPeople(page, 'Padrinho Distraído');
  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toContainText('não cobra duas vezes');

  await page.reload();
  await fillPeople(page, 'Padrinho Atento');
  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toContainText('pode ter sido cobrada');
  await expect(page.getByTestId('problems')).toBeFocused();
  await expectHealthy(page);
  expect(sent.map(({ status }) => status)).toEqual([201, 409]);

  await page.getByTestId('pay-anyway').click();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  expect(sent.map(({ status }) => status)).toEqual([201, 409, 201]);
  expect(sent[1]?.key).toBe(sent[0]?.key);
  expect(sent[2]?.key).not.toBe(sent[0]?.key);
});

test('Pix pago com a aba fechada: a Mochila percebe e esvazia', async ({ page, context }) => {
  await chooseItem(page, 'Jantar Chique com Porção Minúscula', '50');
  await openBag(page);
  await fillPeople(page, 'Tia Ocupada');
  await page.getByTestId('pay').click();
  await expect(page.getByRole('heading', { name: 'Falta só o Pix' })).toBeFocused();
  const orderId = new URL(page.url()).pathname.split('/').at(-1) ?? '';
  await page.close();
  const confirmed = await context.request.post(`/api/dev/orders/${orderId}/confirm`);
  expect(confirmed.status()).toBe(204);

  const later = await context.newPage();
  await later.goto('/mochila');
  await expect(later.getByTestId('paid-notice')).toContainText('Seu pagamento caiu!');
  await expect(later.getByRole('link', { name: 'Mochila, vazia' })).toBeVisible();
  await expect(later.getByTestId('pay')).toBeHidden();
  await expectHealthy(later);
});

test('Pix criado sem código: o QR Code aparece sozinho quando fica pronto', async ({ page }) => {
  let reads = 0;
  await page.route(/\/api\/orders(\/[\da-f-]{36})?$/, async (route) => {
    const response = await route.fetch();
    if (route.request().method() === 'GET') {
      reads += 1;
    }
    if (reads > 2) {
      await route.fulfill({ response });
      return;
    }
    const order = (await response.json()) as object;
    await route.fulfill({ response, json: { ...order, pix: null } });
  });
  await chooseItem(page, 'Jantar Chique com Porção Minúscula', '50');
  await openBag(page);
  await fillPeople(page, 'Tio Paciente');
  await page.getByTestId('pay').click();
  await expect(page.getByText('Ele aparece aqui em instantes')).toBeVisible();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible({ timeout: 12_000 });
});

test('apelido comprido sem espaços não alarga a página', async ({ page }) => {
  await chooseItem(page, 'Jantar Chique com Porção Minúscula', '50');
  await openBag(page);
  await page.getByLabel('Seu nome ou apelido').fill('W'.repeat(40));
  await page.getByLabel(/Recado para John & Laila/).fill('K'.repeat(280));
  // Do topo: no meio da rolagem a barra fixa pode encobrir parte de um botão, e o axe acusa o tamanho.
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await expectHealthy(page);
});

test('Overkill: a piada secreta aparece e segue até a Mochila', async ({ page }) => {
  await page.getByRole('button', { name: 'Quero dar Ímã de Geladeira Obrigatório' }).click();
  await page.getByLabel('Quanto você quer dar?').fill('30,01');
  await expect(page.getByTestId('caption')).toContainText('outra geladeira só para os ímãs');
  await expect(page.getByRole('slider')).toHaveValue('100');
  await page.getByTestId('confirm-item').click();
  await openBag(page);
  await expect(page.getByTestId('bag-line')).toContainText('Modo Patrão');
});

test('recado imortal pago aparece no Hall da Fama, sem valores', async ({ page }) => {
  const nickname = `Lenda ${Date.now().toString(36)}`;
  await chooseItem(page, 'Kit Emergência Queimei o Jantar', '40');
  await openBag(page);
  await fillPeople(page, nickname);
  await page.getByRole('radio', { name: /Recado Imortal Dourado/ }).check({ force: true });
  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toContainText('primeiro escreva o recado');
  await page.getByLabel(/Recado para John & Laila/).fill('Que nunca falte pizza nesta casa.');
  await expect(page.getByTestId('total')).toHaveText('R$\u00a090,00');
  await page.getByTestId('pay').click();
  await confirmPayment(page);
  await page.getByRole('link', { name: 'Ver o mural' }).click();
  const entry = page.getByTestId('hall').getByRole('listitem').filter({ hasText: nickname });
  await expect(entry.first()).toContainText('Que nunca falte pizza nesta casa.');
  await expect(entry.first()).not.toContainText(/R\$|%/);
});
