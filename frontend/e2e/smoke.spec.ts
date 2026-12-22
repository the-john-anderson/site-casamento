import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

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
