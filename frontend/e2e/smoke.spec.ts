import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

import { catalogJson } from '../src/app/testing/fixtures';

/** Erros do console, menos falha de rede da API: a fumaça vale com ou sem backend no ar. */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.includes('/api/')) {
      errors.push(message.text());
    }
  });
  return errors;
}

async function mockCatalog(page: Page): Promise<void> {
  await page.route('**/api/catalog', (route) => route.fulfill({ json: catalogJson }));
}

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((n) => n.html) }))).toEqual([]);
}

test('a página inicial abre com Press Start, mudo acessível e metatags', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page).toHaveTitle(/John & Laila/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    /^https?:\/\/[^/]+\/assets\/og-image\.png$/,
  );
  await expect(page.getByRole('button', { name: 'Mudo' })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: /press start/i }).click();
  await expect(page.getByRole('button', { name: /press start/i })).toBeHidden();
  expect(errors).toEqual([]);
});

for (const path of ['/lojinha', '/mural', '/mochila', '/rota-que-nao-existe']) {
  test(`${path} abre direto, sem rolagem lateral e acessível`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(path);
    await expect(page.getByRole('heading').first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await expectAccessible(page);
    expect(errors).toEqual([]);
  });
}

for (const section of ['lojinha', 'mural']) {
  test(`/${section} já chega rolada até a seção`, async ({ page }) => {
    await page.goto(`/${section}`);
    await expect(page.locator(`#${section}`)).toBeInViewport();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  });
}

for (const path of ['/lojinha#secao-cozinha', '/#secao-cozinha']) {
  test(`${path} abre na seção da lojinha, também ao recarregar`, async ({ page }) => {
    await mockCatalog(page);
    await page.goto(path);
    const aisle = page.locator('#secao-cozinha');
    const top = async (): Promise<number> => Math.round((await aisle.boundingBox())?.y ?? -1);
    await expect.poll(top).toBe(80);
    await expect(page.getByTestId('press-start')).toHaveCount(0);
    await page.reload();
    await expect.poll(top).toBe(80);
  });
}

test('a barra superior leva ao mural em qualquer tela', async ({ page }) => {
  await page.goto('/mochila');
  const link = page.getByRole('navigation', { name: 'Principal' }).getByRole('link', {
    name: 'Mural',
  });
  await expect(link).toBeVisible();
  const box = await link.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await link.click();
  await expect(page.getByRole('heading', { name: 'Hall da Fama' })).toBeInViewport();
});

for (const [name, viewport] of Object.entries({
  'deitado pequeno': { width: 640, height: 320 },
  deitado: { width: 740, height: 360 },
  'em pé': { width: 360, height: 740 },
})) {
  test(`no celular ${name}, o valor do presente aparece sem rolar`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await mockCatalog(page);
    await page.goto('/lojinha');
    await page.getByRole('button', { name: 'Quero dar Sofá da Soneca Lendária' }).click();
    await expect(page.getByLabel('Quanto você quer dar?')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('confirm-item')).toBeInViewport({ ratio: 1 });
  });
}

test('voltar da mochila vazia para a lojinha leva o foco junto', async ({ page }) => {
  await mockCatalog(page);
  const shopHeading = page.getByRole('heading', { name: 'Lojinha', exact: true });
  await page.goto('/mochila');
  // Na primeira vez o Press Start ainda está pendente; na segunda, não.
  for (let visit = 0; visit < 2; visit += 1) {
    await page.getByRole('link', { name: 'Ir para a lojinha' }).press('Enter');
    await expect(shopHeading).toBeFocused();
    await expect(shopHeading).toBeInViewport();
    await page
      .getByRole('link', { name: /mochila/i })
      .first()
      .click();
  }
});
