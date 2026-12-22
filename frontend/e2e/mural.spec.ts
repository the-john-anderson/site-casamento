import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Roda sem depender do que há no banco: as respostas de `/api/mural` são simuladas. */
const LONG_WORD = 'parabéns'.repeat(30);
const XSS = '<img src=x onerror="document.title=1"><b>oi</b>';

function entry(n: number, extra: object = {}): object {
  return {
    id: `0198a5b2-2222-7000-8000-${String(n).padStart(12, '0')}`,
    nickname: `Convidado ${n}`,
    message: 'Felicidades para o casal!',
    item_names: ['Sofá da Soneca Lendária'],
    tier: 'none',
    published_at: new Date(Date.now() - n * 3_600_000).toISOString(),
    ...extra,
  };
}

const firstPage = {
  hall_of_fame: [
    entry(1, { nickname: 'Vó Dirce', tier: 'legendary', message: 'Que sejam muito felizes! 💍' }),
    entry(2, { nickname: 'Tio do Churrasco', tier: 'gold' }),
  ],
  entries: [
    entry(3, { nickname: XSS, message: XSS }),
    entry(4, { nickname: '👩‍👩‍👧‍👦'.repeat(8), message: LONG_WORD, item_names: [LONG_WORD] }),
    entry(5, { nickname: 'خالة', message: 'مبروك للعروسين' }),
  ],
  next_before: '0198a5b2-2222-7000-8000-000000000005',
};

async function mockMural(page: Page): Promise<void> {
  await page.route(/\/api\/mural(\?|$)/, async (route) => {
    const older = new URL(route.request().url()).searchParams.has('before');
    await route.fulfill({
      json: older
        ? {
            hall_of_fame: [],
            entries: [entry(6, { nickname: 'Primo atrasado' })],
            next_before: null,
          }
        : firstPage,
    });
  });
}

test('mostra o Hall da Fama acima do mural, com conteúdo de convidado só como texto', async ({
  page,
}) => {
  await mockMural(page);
  await page.goto('/mural');
  const hall = page.getByTestId('hall');
  const board = page.getByTestId('mural');
  await expect(hall.getByRole('heading', { name: 'Vó Dirce' })).toBeVisible();
  await expect(board.getByRole('heading', { name: XSS })).toBeVisible();
  await expect(board.locator('b, img[src="x"]')).toHaveCount(0);

  const hallBox = await hall.boundingBox();
  const boardBox = await board.boundingBox();
  expect(hallBox?.y ?? Infinity).toBeLessThan(boardBox?.y ?? 0);
  await expect(page.locator('app-mural')).not.toContainText(/R\$|%/);
});

test('palavra gigante e emoji não estouram o layout', async ({ page }) => {
  await mockMural(page);
  await page.goto('/mural');
  await expect(page.getByTestId('mural')).toContainText(LONG_WORD);
  const overflow = await page.evaluate(() => {
    const wide = Array.from(document.querySelectorAll('app-mural-card *:not(.holo):not(svg *)'))
      .filter((element) => element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0)
      .filter((element) => getComputedStyle(element).overflow === 'visible')
      .map((element) => element.className);
    const root = document.documentElement;
    return { page: root.scrollWidth - root.clientWidth, wide };
  });
  expect(overflow).toEqual({ page: 0, wide: [] });
});

test('carrega mais recados e mantém o foco do teclado na lista', async ({ page }) => {
  await mockMural(page);
  await page.goto('/mural');
  const more = page.getByRole('button', { name: 'Ver mais recados' });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Primo atrasado' })).toBeVisible();
  await expect(more).toBeHidden();
  await expect(page.getByText('Fim do mural.')).toBeFocused();
});

test('é acessível e fica parado com movimento reduzido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockMural(page);
  await page.goto('/mural');
  const holo = page.locator('.holo');
  await expect(holo).toHaveCount(1);
  await expect(holo).toHaveCSS('animation-name', 'none');
  await expect(page.getByRole('button', { name: 'Pausar o brilho' })).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page })
    .include('app-mural')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((n) => n.html) }))).toEqual([]);
});

test('o brilho holográfico só corre na tela e pode ser pausado', async ({ page }) => {
  await mockMural(page);
  await page.goto('/mural');
  const holo = page.locator('.holo');
  await page.getByTestId('hall').scrollIntoViewIfNeeded();
  await expect(holo).toHaveCSS('animation-play-state', 'running');
  await page.getByRole('button', { name: 'Pausar o brilho' }).click();
  await expect(holo).toHaveCSS('animation-play-state', 'paused');
  await page.getByRole('button', { name: 'Ligar o brilho' }).click();
  await expect(holo).toHaveCSS('animation-play-state', 'running');
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await expect(holo).toHaveCSS('animation-play-state', 'paused');
});

test('explica a falha e se recupera', async ({ page }) => {
  let failing = true;
  await page.route(/\/api\/mural(\?|$)/, async (route) => {
    await (failing ? route.abort() : route.fulfill({ json: firstPage }));
  });
  await page.goto('/mural');
  const section = page.locator('app-mural');
  await expect(section.getByRole('alert')).toContainText('Sem resposta do servidor');
  failing = false;
  await section.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(page.getByRole('heading', { name: 'Vó Dirce' })).toBeVisible();
  await expect(section.getByRole('alert')).toHaveCount(0);
});
