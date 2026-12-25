import { expect, type Locator, type Page, test } from '@playwright/test';

import { PRIVACY_VERSION } from '../src/app/core/legal/legal';
import {
  chooseItem,
  confirmPayment,
  enter,
  expectHealthy,
  fillPayer,
  openBag,
  orderIdOf,
  PAYER,
  unique,
  writeMessage,
} from './support';

const ENTRY_ID = '0198a5b2-2222-7000-8000-000000000001';
const ORDER_ID = '0198a5b2-1111-7000-8000-000000000001';

const summary = {
  paid_total: '4820.50',
  gifts_total: '4670.50',
  immortal_total: '150.00',
  paid_orders: 12,
  pending_orders: 2,
  refunded_orders: 1,
  items: [
    { item_id: 'sofa-soneca', name: 'Sofá da Soneca Lendária', total: '3200.00', contributions: 7 },
    { item_id: 'air-fryer', name: 'Air Fryer Nível 100', total: '1430.50', contributions: 5 },
    {
      item_id: 'kit-ifood',
      name: 'Kit Emergência Queimei o Jantar',
      total: '40.00',
      contributions: 1,
    },
  ],
};
const order = {
  id: ORDER_ID,
  status: 'paid',
  nickname: 'Tia do Pavê',
  payer_name: 'Maria Convidada',
  payer_email: 'maria@example.com',
  message: 'Felicidades!',
  immortal_tier: 'gold',
  total: '370.00',
  method: 'credit_card',
  installments: 3,
  lines: [{ item_id: 'sofa-soneca', name: 'Sofá', amount: '320.00', percent: '10.00' }],
  created_at: '2027-01-01T12:00:00Z',
  paid_at: '2027-01-01T12:01:00Z',
  privacy_version: PRIVACY_VERSION,
  privacy_accepted_at: '2027-01-01T12:00:00Z',
  anonymized_at: null,
};
const entry = {
  id: ENTRY_ID,
  nickname: 'Tia do Pavê',
  message: 'Felicidades!',
  item_names: ['Sofá da Soneca Lendária'],
  tier: 'common',
  published_at: '2027-01-01T12:01:00Z',
  hidden: false,
  order_id: ORDER_ID,
};

async function mockAdmin(page: Page, patchStatus = 200): Promise<void> {
  await page.route('**/api/admin/**', async (route) => {
    const request = route.request();
    if (request.method() === 'PATCH') {
      const { hidden } = request.postDataJSON() as { hidden: boolean };
      await (patchStatus === 200
        ? route.fulfill({ json: { ...entry, hidden } })
        : route.fulfill({
            status: patchStatus,
            contentType: 'application/problem+json',
            json: {
              type: 'urn:pokemart:error:internal',
              title: 'Erro',
              status: patchStatus,
              detail: 'O servidor tropeçou.',
            },
          }));
      return;
    }
    const path = new URL(request.url()).pathname;
    await route.fulfill({
      json: path.endsWith('/summary')
        ? summary
        : path.endsWith('/orders')
          ? { orders: [order], next_before: null }
          : { entries: [entry], next_before: null },
    });
  });
}

test('mostra totais, presentes e contribuições', async ({ page }) => {
  await mockAdmin(page);
  await page.goto('/admin');
  await expect(page.getByText('R$ 4.820,50')).toBeVisible();
  await expect(page.getByRole('row', { name: /Sofá da Soneca Lendária.*R\$/ })).toBeVisible();
  await expectHealthy(page);

  await page.getByRole('button', { name: 'Contribuições' }).click();
  await expect(page.getByRole('rowheader', { name: /Tia do Pavê/ })).toBeVisible();
  await page.getByRole('button', { name: /^Detalhes/ }).click();
  await expect(page.getByText('maria@example.com')).toBeVisible();
  await expect(page.getByText('(10%)')).toBeVisible();
  await expect(page.getByTestId('privacy-acceptance')).toContainText(
    `Versão ${PRIVACY_VERSION}, em`,
  );
  await expectHealthy(page);
});

test('o diálogo de apagar dados diz o que some e o que fica, e é acessível', async ({ page }) => {
  await mockAdmin(page);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Contribuições' }).click();
  await page.getByRole('button', { name: /^Detalhes/ }).click();
  await page.getByRole('button', { name: /^Apagar dados pessoais/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Apagar os dados pessoais?' });
  await expect(dialog).toContainText('Nome completo e e-mail');
  await expect(dialog).toContainText('Presentes, valores, forma de pagamento e datas');
  await expectHealthy(page);
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('maria@example.com')).toBeVisible();
});

test('oculta um recado depois de confirmar e mostra de novo', async ({ page }) => {
  await mockAdmin(page);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Mural', exact: true }).click();
  await page.getByRole('button', { name: /^Ocultar o recado/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Ocultar este recado?' });
  await expect(dialog).toContainText('Felicidades!');
  await dialog.getByRole('button', { name: 'Ocultar do mural' }).click();
  await expect(dialog).toBeHidden();
  const restore = page.getByRole('button', { name: /^Mostrar de novo/ });
  await expect(restore).toBeFocused();
  await expectHealthy(page);
  await restore.click();
  await expect(page.getByRole('button', { name: /^Ocultar o recado/ })).toBeVisible();
});

test('desfaz a ocultação quando o servidor recusa', async ({ page }) => {
  await mockAdmin(page, 500);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Mural', exact: true }).click();
  await page.getByRole('button', { name: /^Ocultar o recado/ }).click();
  await page.getByRole('button', { name: 'Ocultar do mural' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('O servidor tropeçou.');
  await expect(page.getByRole('button', { name: /^Ocultar o recado/ })).toBeVisible();
});

test('sem sessão, o botão recarrega a página inteira para passar pelo login', async ({ page }) => {
  await page.route('**/api/admin/**', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/problem+json',
      json: {
        type: 'urn:pokemart:error:unauthorized',
        title: 'Não autorizado',
        status: 401,
        detail: 'Entre com a sua conta para continuar.',
      },
    }),
  );
  await page.goto('/admin');
  await expect(page.locator('main').getByRole('alert')).toContainText('Cloudflare Access');
  await expectHealthy(page);
  const navigation = page.waitForRequest(
    (request) => request.isNavigationRequest() && new URL(request.url()).pathname === '/admin',
  );
  await page.getByRole('link', { name: 'Recarregar e entrar' }).click();
  await navigation;
});

/** Sem simulação: o site de teste abre o painel sem o Cloudflare Access. */
test.describe('painel de verdade, com pedido feito no site', () => {
  /** Faz um pedido com recado dourado e devolve o id. */
  async function placeOrder(page: Page, nickname: string, message: string): Promise<string> {
    await enter(page, '/lojinha');
    await chooseItem(page, 'Kit Emergência Queimei o Jantar', '40');
    await openBag(page);
    await writeMessage(page, 'gold', message, nickname);
    await fillPayer(page);
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/pedido\/[\da-f-]{36}$/);
    return orderIdOf(page);
  }

  /** Abre a lista e carrega páginas até achar o pedido: os outros testes também criam os seus. */
  async function findOrder(page: Page, id: string): Promise<Locator> {
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Contribuições' }).click();
    const row = page.locator(`[data-order="${id}"]`);
    const more = page.getByRole('button', { name: 'Carregar mais contribuições' });
    await expect(async () => {
      if ((await row.count()) === 0) {
        await more.click({ timeout: 1000 });
      }
      await expect(row).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    return row;
  }

  test('o pedido aparece com o aceite, é anonimizado pela tela e some do mural', async ({
    page,
  }) => {
    const startedAt = new Date();
    const nickname = unique('Titular');
    const message = unique('Apague depois, por favor.');
    const orderId = await placeOrder(page, nickname, message);
    await confirmPayment(page);
    expect(await (await page.request.get('/api/mural')).text()).toContain(message);

    let row = await findOrder(page, orderId);
    await expect(row).toContainText(nickname);
    await expect(row).toContainText(PAYER.name);
    await expect(row).toContainText('R$\u00a090,00');
    await row.getByRole('button', { name: /^Detalhes/ }).click();
    await expect(row).toContainText(PAYER.email);
    await expect(row).toContainText(message);
    // Data de antes e de depois: o teste pode atravessar a meia-noite.
    const days = [startedAt, new Date()].map((date) =>
      date.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
    );
    await expect(row.getByTestId('privacy-acceptance')).toHaveText(
      new RegExp(`Versão ${PRIVACY_VERSION}, em (${days.join('|')}), \\d{2}:\\d{2}`),
    );

    await row.getByRole('button', { name: /^Apagar dados pessoais/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Apagar os dados pessoais?' });
    await expect(dialog).toContainText(nickname);
    await expect(dialog).toContainText('Não tem volta.');
    await dialog.getByRole('button', { name: 'Apagar de vez' }).click();
    await expect(dialog).toBeHidden();
    await expect(row.getByTestId('anonymized-at')).toContainText('Apagados em');

    // Vale o que o servidor guardou, não só o que a tela mostra: abre o painel de novo.
    row = await findOrder(page, orderId);
    await row.getByRole('button', { name: /^Detalhes/ }).click();
    await expect(row).toContainText('Dados apagados');
    await expect(row).toContainText('R$\u00a090,00');
    await expect(row.getByTestId('privacy-acceptance')).toContainText(PRIVACY_VERSION);
    for (const personal of [nickname, message, PAYER.name, PAYER.email]) {
      await expect(row).not.toContainText(personal);
    }
    await expect(row.getByTestId('anonymize-order')).toHaveCount(0);
    await expectHealthy(page);

    const mural = await (await page.request.get('/api/mural')).text();
    expect(mural).not.toContain(message);
    expect(mural).not.toContain(nickname);
    await page.goto(`/pedido/${orderId}`);
    await expect(page.getByRole('heading', { name: 'Pedido não encontrado' })).toBeVisible();
  });

  test('pedido que ainda espera pagamento não é apagado, e o painel diz por quê', async ({
    page,
  }) => {
    const nickname = unique('Apressado');
    const orderId = await placeOrder(page, nickname, unique('Ainda não paguei.'));
    const row = await findOrder(page, orderId);
    await row.getByRole('button', { name: /^Detalhes/ }).click();
    await row.getByRole('button', { name: /^Apagar dados pessoais/ }).click();
    await page.getByRole('button', { name: 'Apagar de vez' }).click();
    await expect(row.getByTestId('anonymize-error')).toContainText(
      'Nada foi apagado: este pedido ainda espera pagamento.',
    );
    await expect(row).toContainText(nickname);
    await expect(row).toContainText(PAYER.email);
  });
});
