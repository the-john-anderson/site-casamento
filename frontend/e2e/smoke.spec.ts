import { expect, type Page, test } from '@playwright/test';

import { muralEntryJson } from '../src/app/testing/fixtures';
import {
  chooseItem,
  collectErrors,
  confirmPayment,
  enter,
  expectAccessible,
  expectHealthy,
  fillPayer,
  gate,
  mockCatalog,
  openBag,
  startButton,
} from './support';

test('a página inicial abre com PRESS START, metatags e som ligado', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page).toHaveTitle(/John & Laila/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    `${new URL(page.url()).origin}/assets/og-image.png`,
  );
  await expect(startButton(page)).toBeEnabled();
  await expectAccessible(page);

  await startButton(page).click();
  await expect(gate(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mudo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mudo' })).toHaveAttribute('aria-pressed', 'false');
  await expectHealthy(page);
  expect(errors).toEqual([]);
});

for (const [path, section] of [
  ['/lojinha', 'lojinha'],
  ['/mural', 'mural'],
] as const) {
  test(`${path} chega rolada até a seção, sem rolagem lateral e acessível`, async ({ page }) => {
    const errors = collectErrors(page);
    await enter(page, path);
    await expect(page.locator(`#${section}`)).toBeInViewport();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    await expectHealthy(page);
    expect(errors).toEqual([]);
  });
}

for (const path of ['/mochila', '/rota-que-nao-existe']) {
  test(`${path} abre direto, sem rolagem lateral e acessível`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(gate(page)).toHaveCount(0);
    await expectHealthy(page);
    expect(errors).toEqual([]);
  });
}

for (const path of ['/lojinha#secao-cozinha', '/#secao-cozinha']) {
  test(`${path} abre na seção da lojinha, também ao recarregar`, async ({ page }) => {
    // Com o catálogo de verdade: no dos testes unitários a página acaba antes de a prateleira subir.
    await enter(page, path);
    const aisle = page.locator('#secao-cozinha');
    // A prateleira para logo abaixo das pílulas, com o respiro que o CSS reserva.
    const offset = async (): Promise<number> => {
      const gap = await page.evaluate(() =>
        Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
      );
      return Math.abs(((await aisle.boundingBox())?.y ?? Infinity) - gap);
    };
    await expect.poll(offset).toBeLessThanOrEqual(1);
    await page.reload();
    await expect(page.getByTestId('pills')).toBeVisible();
    await expect(gate(page)).toHaveCount(0);
    await expect.poll(offset).toBeLessThanOrEqual(1);
    const bag = await page.getByTestId('bag-pill').boundingBox();
    expect((await aisle.boundingBox())?.y).toBeGreaterThan((bag?.y ?? 0) + (bag?.height ?? 0));
  });
}

test('aba aberta antes de uma publicação: o clique abre a página nova por inteiro', async ({
  page,
}) => {
  await enter(page);
  // O código da Mochila que esta aba conhece já saiu do servidor.
  let published = false;
  page.on('request', (request) => {
    published ||= request.isNavigationRequest();
  });
  await page.route(/\/chunk-[^/]+\.js$/, (route) =>
    published ? route.continue() : route.fulfill({ status: 404, body: '' }),
  );
  await page.getByTestId('bag-pill').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sua Mochila' })).toBeVisible();
  const opened = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.name);
  expect(opened).toMatch(/\/mochila$/);
});

test('recarregar em uma prateleira devolve a ela também o foco', async ({ page }) => {
  const shelf = page.locator('#secao-cozinha');
  const title = shelf.getByRole('heading', { level: 3 });
  await enter(page, '/lojinha#secao-cozinha');
  await expect(title).toBeFocused();
  // O catálogo demora mais que a página: a prateleira ainda não existe quando ela abre.
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/catalog', async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await expect(page.getByTestId('pills')).toBeVisible();
  await expect(shelf).toHaveCount(0);
  release();
  await expect(shelf).toBeInViewport();
  await expect(title).toBeFocused();
});

for (const [name, viewport] of Object.entries({
  'deitado pequeno': { width: 640, height: 320 },
  deitado: { width: 740, height: 360 },
  'em pé': { width: 360, height: 740 },
})) {
  test(`no celular ${name}, o valor do presente aparece sem rolar`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await mockCatalog(page);
    await enter(page, '/lojinha');
    await page.getByRole('button', { name: 'Quero dar Sofá da Soneca Lendária' }).click();
    await expect(page.getByLabel('Quanto você quer dar?')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('confirm-item')).toBeInViewport({ ratio: 1 });
  });
}

test('voltar da mochila vazia para a lojinha leva o foco junto', async ({ page }) => {
  await mockCatalog(page);
  const shopHeading = page.getByRole('heading', { name: 'Lojinha', exact: true });
  await page.goto('/mochila');
  // Na primeira vez o PRESS START ainda está pendente; na segunda, não.
  for (const isFirst of [true, false]) {
    await page.getByRole('link', { name: 'Ir para a lojinha' }).press('Enter');
    if (isFirst) {
      await expect(startButton(page)).toBeFocused();
      await page.keyboard.press('Enter');
    }
    await expect(gate(page)).toHaveCount(0);
    await expect(shopHeading).toBeFocused();
    await expect(shopHeading).toBeInViewport();
    await page.getByTestId('bag-pill').click();
  }
});

/** Assuntos que o site não toca. `\b` não serve: em JavaScript ele não conhece letra acentuada. */
const FORBIDDEN =
  /(?<!\p{L})(?:div[oó]rci\p{L}*|divorcia\p{L}*|separaç\p{L}+|separad\p{L}+|separar\p{L}*|ex|pens(?:ão|ões)|(?:bis)?av[óô]s?|v[óô]|vov[óô]s?|vovozinh\p{L}+)(?!\p{L})/giu;

/** Tudo que a página diz: texto, inclusive o escondido, e o que só o leitor de tela ou o link contam. */
async function spokenText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const parts = [document.title];
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const { parentElement, textContent } = walker.currentNode;
      if (parentElement?.closest('script, style') === null) {
        parts.push(textContent ?? '');
      }
    }
    const spoken = ['aria-label', 'aria-description', 'alt', 'title', 'placeholder', 'content'];
    for (const attribute of spoken) {
      for (const element of document.querySelectorAll(`[${attribute}]`)) {
        parts.push(element.getAttribute(attribute) ?? '');
      }
    }
    return parts.join('\n');
  });
}

async function expectEditorial(page: Page): Promise<void> {
  const text = await spokenText(page);
  expect(text.length).toBeGreaterThan(200);
  expect(text.match(FORBIDDEN) ?? []).toEqual([]);
}

test('o catálogo não fala de divórcio, separação, ex, pensão nem avó', async ({ request }) => {
  const catalog = await (await request.get('/api/catalog')).text();
  expect(catalog).toContain('Teclado');
  expect(catalog).toContain(
    'O recado que o admin não apaga. Pode caprichar na humilhação pública dos noivos — só não escreva nada que exija advogado na segunda-feira.',
  );
  expect(catalog.match(FORBIDDEN) ?? []).toEqual([]);
  // A própria varredura precisa pegar o que procura.
  const samples =
    'Teclado Mecânico do Divórcio, separação, ex-marido, pensão, respeite a avó, vovó';
  expect(samples.match(FORBIDDEN)).toHaveLength(6);
  expect('exemplo, próximo, avós não: avocado, expresso'.match(FORBIDDEN)).toEqual(['avós']);
});

test('a página inicial e os diálogos dela também não', async ({ page }) => {
  // O mural de verdade traz recados de convidados, que não são texto do site.
  await page.route('**/api/mural*', (route) =>
    route.fulfill({
      json: {
        hall_of_fame: [{ ...muralEntryJson, tier: 'legendary' }],
        entries: [muralEntryJson],
        next_before: null,
      },
    }),
  );
  await page.goto('/');
  await expect(startButton(page)).toBeEnabled();
  await expectEditorial(page);
  await startButton(page).click();
  await expect(page.getByTestId('broke-mode')).toBeAttached();
  await expect(page.getByTestId('mural-board').getByText('Tia do Pavê')).toBeAttached();
  await expectEditorial(page);

  await page.getByTestId('broke-mode').click();
  await expect(page.getByTestId('broke-confirm')).toBeVisible();
  await expectEditorial(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('broke-confirm')).toBeHidden();
  await page
    .getByRole('button', { name: /^Quero dar/ })
    .first()
    .click();
  await expect(page.getByTestId('confirm-item')).toBeVisible();
  await expectEditorial(page);
});

test('o mural vazio também não', async ({ page }) => {
  await page.route('**/api/mural*', (route) =>
    route.fulfill({ json: { hall_of_fame: [], entries: [], next_before: null } }),
  );
  await enter(page, '/mural');
  await expect(page.getByText('Dá para ouvir o grilo daqui.')).toBeVisible();
  await expectEditorial(page);
});

test('nem a Mochila, o pagamento e a confirmação do pedido', async ({ page }) => {
  await page.goto('/mochila');
  await expect(page.getByRole('link', { name: 'Ir para a lojinha' })).toBeVisible();
  await expectEditorial(page);

  await enter(page, '/lojinha');
  await page.getByTestId('broke-mode').click();
  await page.getByTestId('broke-confirm').click();
  await expect(page.getByTestId('pay')).toBeVisible();
  await page.getByRole('radio', { name: /^Sim, quero deixar um recado/ }).check();
  await expect(page.getByTestId('message-fields')).toBeVisible();
  await expectEditorial(page);
  await page.getByRole('radio', { name: /^Cartão de crédito/ }).check();
  await expect(page.getByLabel('Número do cartão')).toBeVisible();
  await expectEditorial(page);

  await page.getByRole('radio', { name: /^Não/ }).check();
  await page.getByRole('radio', { name: /^Pix/ }).check();
  await fillPayer(page);
  await page.getByTestId('pay').click();
  await expect(page.getByRole('button', { name: 'Simular pagamento' })).toBeVisible();
  await expectEditorial(page);
  await confirmPayment(page);
  await expectEditorial(page);
});

for (const path of ['/privacidade', '/termos', '/rota-que-nao-existe', '/admin']) {
  test(`nem ${path}`, async ({ page }) => {
    // No painel, só o texto do site: os recados são dos convidados.
    await page.route('**/api/admin/orders*', (route) =>
      route.fulfill({ json: { orders: [], next_before: null } }),
    );
    await page.route('**/api/admin/mural*', (route) =>
      route.fulfill({ json: { entries: [], next_before: null } }),
    );
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectEditorial(page);
    if (path === '/admin') {
      for (const [tab, heading] of [
        ['Contribuições', 'Contribuições'],
        ['Mural', 'Moderação'],
      ] as const) {
        await page.getByRole('button', { name: tab }).click();
        await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
        await page.waitForLoadState('networkidle');
        await expectEditorial(page);
      }
    }
  });
}

test('uma escolha feita na lojinha chega à Mochila', async ({ page }) => {
  await enter(page, '/lojinha');
  const first = page.getByRole('button', { name: /^Quero dar/ }).first();
  const name = ((await first.getAttribute('aria-label')) ?? (await first.innerText()))
    .replace('Quero dar', '')
    .trim();
  await chooseItem(page, name);
  await openBag(page);
  await expect(page.getByRole('main')).toContainText(name);
  await expectHealthy(page);
});
