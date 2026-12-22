import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** O painel exige o token do Cloudflare Access, então aqui as respostas são simuladas. */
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
};
const entry = {
  id: ENTRY_ID,
  nickname: 'Tia do Pavê',
  message: 'Felicidades!',
  item_names: ['Sofá da Soneca Lendária'],
  tier: 'none',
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

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((n) => n.html) }))).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
}

test('mostra totais, presentes e contribuições', async ({ page }) => {
  await mockAdmin(page);
  await page.goto('/admin');
  await expect(page.getByText('R$ 4.820,50')).toBeVisible();
  await expect(page.getByRole('row', { name: /Sofá da Soneca Lendária.*R\$/ })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Contribuições' }).click();
  await expect(page.getByRole('rowheader', { name: /Tia do Pavê/ })).toBeVisible();
  await page.getByRole('button', { name: /^Detalhes/ }).click();
  await expect(page.getByText('maria@example.com')).toBeVisible();
  await expect(page.getByText('(10%)')).toBeVisible();
  await expectAccessible(page);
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
  await expectAccessible(page);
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
  await expectAccessible(page);
  const navigation = page.waitForRequest(
    (request) => request.isNavigationRequest() && new URL(request.url()).pathname === '/admin',
  );
  await page.getByRole('link', { name: 'Recarregar e entrar' }).click();
  await navigation;
});
