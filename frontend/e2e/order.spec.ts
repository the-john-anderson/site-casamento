import { expect, test } from '@playwright/test';

import {
  chooseItem,
  confirmPayment,
  enter,
  expectHealthy,
  expectNoTrace,
  expectSerious,
  fillPayer,
  followPage,
  openBag,
  orderIdOf,
  startButton,
} from './support';

const DINNER = 'Jantar Chique com Porção Minúscula';

test('Pix do começo ao fim: Mochila, QR Code, recarregar e Level Up', async ({ page }) => {
  const trail = followPage(page);
  await enter(page, '/lojinha');
  await chooseItem(page, 'Air Fryer Nível 100', '65');
  await openBag(page);
  await expect(page.getByTestId('bag-line')).toHaveCount(1);
  await page.getByRole('button', { name: 'Hoje não' }).click();
  await expect(page.getByTestId('upsell')).toBeHidden();

  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toBeFocused();
  await expectHealthy(page);

  await fillPayer(page);
  await page.getByTestId('pay').click();
  await expect(page.getByRole('heading', { name: 'Aguardando pagamento via Pix' })).toBeFocused();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  await expect(page.getByTestId('pix-code')).not.toHaveValue('');
  await expectSerious(page.getByTestId('order-pending'));
  await expectHealthy(page);

  await page.reload();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  await expect(page.getByTestId('bag-pill')).toHaveAccessibleName('Mochila, 1 presente');
  await confirmPayment(page);
  await expect(page.getByRole('heading', { name: /Level Up/ })).toBeVisible();
  await expect(page.locator('app-level-up')).toContainText('O recibo é enviado para o seu e-mail.');
  await expect(page.getByTestId('bag-pill')).toHaveAccessibleName('Mochila, vazia');
  // A chuva de pixels tem o próprio teste, logo abaixo.
  await expect(page.locator('pm-pixel-burst i')).toHaveCount(0);
  await expectHealthy(page);
  await expectNoTrace(page, trail);
});

test('a festa da confirmação não deixa a página rolar para o lado', async ({ page }) => {
  await enter(page, '/lojinha');
  await chooseItem(page, DINNER, '50');
  await openBag(page);
  await fillPayer(page);
  await page.getByTestId('pay').click();
  await expect(page.getByRole('heading', { name: 'Aguardando pagamento via Pix' })).toBeFocused();
  // A chuva dura um segundo: mede a cada quadro e guarda a maior sobra.
  await page.evaluate(() => {
    const root = document.documentElement;
    const measure = (): void => {
      const overflow = root.scrollWidth - root.clientWidth;
      root.dataset['overflow'] = `${Math.max(overflow, Number(root.dataset['overflow'] ?? 0))}`;
      if (document.querySelector('pm-pixel-burst i')) {
        root.dataset['party'] = 'yes';
      }
      requestAnimationFrame(measure);
    };
    measure();
  });
  await confirmPayment(page);
  await expect(page.locator('html')).toHaveAttribute('data-party', 'yes');
  await expect(page.locator('pm-pixel-burst i')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-overflow', '0');
});

test('o código Pix é copiado inteiro com um toque', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await enter(page, '/lojinha');
  await chooseItem(page, DINNER, '50');
  await openBag(page);
  await fillPayer(page);
  await page.getByTestId('pay').click();
  const code = await page.getByTestId('pix-code').inputValue();
  expect(code).not.toBe('');
  await page.getByRole('button', { name: 'Copiar código Pix' }).click();
  await expect(page.getByRole('button', { name: 'Código copiado' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
});

test('Pix pago com a aba fechada: a Mochila percebe e esvazia', async ({ page, context }) => {
  await enter(page, '/lojinha');
  await chooseItem(page, DINNER, '50');
  await openBag(page);
  await fillPayer(page);
  await page.getByTestId('pay').click();
  await expect(page.getByRole('heading', { name: 'Aguardando pagamento via Pix' })).toBeFocused();
  const orderId = orderIdOf(page);
  await page.close();
  const confirmed = await context.request.post(`/api/dev/orders/${orderId}/confirm`);
  expect(confirmed.status()).toBe(204);

  const later = await context.newPage();
  await later.goto('/mochila');
  await expect(later.getByTestId('paid-notice')).toContainText('Pagamento confirmado!');
  await expect(later.getByText('Só tem vento aqui dentro.')).toBeVisible();
  await expect(later.getByTestId('pay')).toBeHidden();
  await expectHealthy(later);
  await later.getByRole('link', { name: 'Ir para a lojinha' }).click();
  // Aba nova, que entrou direto pela Mochila: a tela de título ainda não tinha aparecido.
  await startButton(later).click();
  await expect(later.getByTestId('bag-pill')).toHaveAccessibleName('Mochila, vazia');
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
  await enter(page, '/lojinha');
  await chooseItem(page, DINNER, '50');
  await openBag(page);
  await fillPayer(page);
  await page.getByTestId('pay').click();
  await expect(page.getByText('aparecerá aqui em instantes')).toBeVisible();
  await expectSerious(page.getByTestId('order-pending'));
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible({ timeout: 12_000 });
});

for (const [status, method, title] of [
  ['declined', 'credit_card', 'Pagamento não autorizado'],
  ['expired', 'pix', 'Prazo do Pix expirado'],
  ['expired', 'credit_card', 'Pagamento não confirmado'],
  ['refunded', 'pix', 'Pagamento estornado'],
] as const) {
  test(`pedido ${status}, ${method}: texto claro, sem piada, e o próximo passo`, async ({
    page,
  }) => {
    const id = '0198a5b2-1111-7000-8000-000000000001';
    // O gateway simulado só confirma: os outros desfechos chegam pelo webhook do Asaas.
    await page.route(`**/api/orders/${id}`, (route) =>
      route.fulfill({
        json: {
          id,
          status,
          total: '50.00',
          gifts_total: '50.00',
          immortal_total: '0.00',
          method,
          installments: 1,
          lines: [{ item_id: 'jantar-romantico', name: DINNER, amount: '50.00', overkill: false }],
          immortal_tier: 'none',
          pix: null,
          created_at: '2027-01-01T12:00:00Z',
          paid_at: null,
        },
      }),
    );
    await page.goto(`/pedido/${id}`);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expectSerious(page.getByTestId('order-ending'));
    await expectHealthy(page);
    await expect(
      page.getByTestId('order-ending').getByRole('link', {
        name: status === 'refunded' ? 'Voltar à lojinha' : 'Voltar à Mochila',
      }),
    ).toBeVisible();
  });
}

test('em outro navegador, o pedido de alguém não abre', async ({ page, browser }) => {
  await enter(page, '/lojinha');
  await chooseItem(page, DINNER, '50');
  await openBag(page);
  await fillPayer(page);
  await page.getByTestId('pay').click();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();

  const stranger = await browser.newContext();
  const visit = await stranger.newPage();
  await visit.goto(page.url());
  await expect(visit.getByRole('heading', { name: 'Pedido não encontrado' })).toBeVisible();
  await expect(visit.locator('main')).not.toContainText(DINNER);
  await expectSerious(visit.getByTestId('order-ending'));
  await stranger.close();
});
