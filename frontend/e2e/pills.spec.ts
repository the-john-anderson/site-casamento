import { expect, type Locator, type Page, test } from '@playwright/test';

import { chooseItem, enter, mockCatalog, openBag } from './support';

const SOFA = 'Sofá da Soneca Lendária';
const STORY = { id: 'historia', pill: 'História' };
/** As seções com título próprio, que recebe o foco na chegada. */
const TITLED = [
  { id: 'mural', pill: 'Mural', title: 'Hall da Fama' },
  { id: 'lojinha', pill: 'Lojinha', title: 'Lojinha' },
];
const SECTIONS = [STORY, ...TITLED];

function navigation(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Navegação principal' });
}

function pill(page: Page, name: string): Locator {
  return navigation(page).getByRole('link', { name, exact: true });
}

/** Só uma pílula acesa por vez, e é esta. */
async function expectActive(page: Page, name: string): Promise<void> {
  await expect(pill(page, name)).toHaveAttribute('aria-current', 'true');
  await expect(navigation(page).locator('[aria-current]')).toHaveCount(1);
}

async function scrollTo(page: Page, id: string): Promise<void> {
  await page.locator(`#${id}`).evaluate((section) => {
    section.scrollIntoView({ behavior: 'instant', block: 'start' });
  });
}

/**
 * Pontos do elemento (cantos e centro) em que um clique cairia em outra coisa. Vale para onde ele
 * estiver na tela: quem chama escolhe a rolagem.
 */
async function coveredPoints(target: Locator): Promise<string[]> {
  return target.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const spots = [
      [0.5, 0.5],
      [0.1, 0.25],
      [0.9, 0.25],
      [0.1, 0.75],
      [0.9, 0.75],
    ] as const;
    return spots.flatMap(([across, down]) => {
      const hit = document.elementFromPoint(left + width * across, top + height * down);
      return hit && element.contains(hit) ? [] : [`${across},${down}: ${hit?.tagName ?? 'fora'}`];
    });
  });
}

test('a página segue História, Mural, Lojinha e rodapé, sem a barra antiga', async ({ page }) => {
  await enter(page);
  const order = await page.evaluate(() => {
    const parts = ['#historia', '#mural', '#lojinha', '[data-testid="site-footer"]'].map((part) =>
      document.querySelector(part),
    );
    return parts.slice(1).map((part, index) => {
      const previous = parts[index];
      return Boolean(
        part &&
        previous &&
        previous.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING &&
        previous.getBoundingClientRect().bottom <= part.getBoundingClientRect().top + 1,
      );
    });
  });
  expect(order).toEqual([true, true, true]);
  const headings = page.getByRole('main').getByRole('heading', { level: 2 });
  await expect(
    headings.filter({ hasText: /^(Hall da Fama|Mural de recados|Lojinha)$/ }),
  ).toHaveText(['Hall da Fama', 'Mural de recados', 'Lojinha']);

  await expect(page.getByRole('banner')).toHaveCount(0);
  await expect(page.locator('app-top-bar, app-root > header')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Principal', exact: true })).toHaveCount(0);
});

test('a pílula acesa acompanha a rolagem, na ida e na volta', async ({ page }) => {
  await enter(page);
  await expectActive(page, 'História');
  for (const { id, pill: name } of [...SECTIONS, ...SECTIONS.toReversed()]) {
    await scrollTo(page, id);
    await expectActive(page, name);
  }
});

test('cada pílula leva à sua seção, com o foco no título, e o botão voltar desfaz', async ({
  page,
}) => {
  await enter(page);
  for (const { id, pill: name, title } of TITLED) {
    await pill(page, name).click();
    await expect(page).toHaveURL(new RegExp(`/#${id}$`));
    const heading = page.getByRole('heading', { name: title, exact: true });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expectActive(page, name);
    // O título chega livre: nenhuma pílula parou em cima dele.
    await expect.poll(() => coveredPoints(heading)).toEqual([]);
  }
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Hall da Fama' })).toBeInViewport();
  await expectActive(page, 'Mural');

  await pill(page, 'História').click();
  await expectActive(page, 'História');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('a pílula da Mochila conta os presentes e leva até eles', async ({ page }) => {
  await mockCatalog(page);
  await enter(page, '/lojinha');
  const bag = page.getByTestId('bag-pill');
  await expect(bag).toHaveAccessibleName('Mochila, vazia');
  await chooseItem(page, SOFA);
  await expect(bag).toHaveAccessibleName('Mochila, 1 presente');
  await expect(bag.locator('.badge')).toHaveText('1');
  await chooseItem(page, 'Kit Emergência Queimei o Jantar');
  await expect(bag).toHaveAccessibleName('Mochila, 2 presentes');
  await expect(bag.locator('.badge')).toHaveText('2');
  await page.reload();
  await expect(bag).toHaveAccessibleName('Mochila, 2 presentes');
  await openBag(page);
  await expect(page).toHaveURL(/\/mochila$/);
});

test('todas as pílulas têm alvo de 44 px, cabem na tela e não se sobrepõem', async ({ page }) => {
  await mockCatalog(page);
  await enter(page, '/lojinha');
  await chooseItem(page, SOFA);
  const sizes = [page.viewportSize(), { width: 320, height: 568 }, { width: 640, height: 320 }];
  for (const viewport of sizes) {
    if (viewport) {
      await page.setViewportSize(viewport);
    }
    const controls = page.getByTestId('pills').locator('a, button');
    await expect(controls).toHaveCount(6);
    const boxes: { x: number; y: number; width: number; height: number }[] = [];
    for (const control of await controls.all()) {
      await expect(control).toBeInViewport({ ratio: 1 });
      const box = await control.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(await coveredPoints(control)).toEqual([]);
      boxes.push(box ?? { x: 0, y: 0, width: 0, height: 0 });
    }
    const overlaps = boxes.flatMap((first, index) =>
      boxes
        .slice(index + 1)
        .filter(
          (second) =>
            first.x < second.x + second.width - 1 &&
            second.x < first.x + first.width - 1 &&
            first.y < second.y + second.height - 1 &&
            second.y < first.y + first.height - 1,
        ),
    );
    expect(overlaps).toEqual([]);
  }
});

test('pelo teclado: pular para o conteúdo, som, seções e Mochila, na ordem da tela', async ({
  page,
}) => {
  await enter(page, '/lojinha');
  const skip = page.getByRole('link', { name: 'Pular para o conteúdo' });
  await skip.focus();
  await expect(skip).toBeInViewport({ ratio: 1 });
  const stops = [
    page.getByRole('button', { name: 'Mudo' }),
    page.getByRole('button', { name: 'Música' }),
    ...SECTIONS.map(({ pill: name }) => pill(page, name)),
    page.getByTestId('bag-pill'),
  ];
  for (const stop of stops) {
    await page.keyboard.press('Tab');
    await expect(stop).toBeFocused();
  }
  await skip.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#conteudo')).toBeFocused();
  await expect(page).toHaveURL(/\/lojinha$/);

  await pill(page, 'Mural').press('Enter');
  await expect(page.getByRole('heading', { name: 'Hall da Fama' })).toBeFocused();
});

test('um diálogo aberto fica por cima das pílulas', async ({ page }) => {
  await mockCatalog(page);
  await enter(page, '/lojinha');
  await page.getByRole('button', { name: `Quero dar ${SOFA}` }).click();
  await expect(page.getByTestId('confirm-item')).toBeInViewport({ ratio: 1 });
  await expect.poll(() => coveredPoints(page.getByTestId('confirm-item'))).toEqual([]);
  for (const control of await page.getByTestId('pills').locator('a, button').all()) {
    expect(await coveredPoints(control)).not.toEqual([]);
  }
});

for (const viewport of [
  { width: 360, height: 740 },
  { width: 1280, height: 720 },
]) {
  test(`em ${viewport.width}x${viewport.height}, nada cobre o botão de pagar nem os campos`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await mockCatalog(page);
    await enter(page, '/lojinha');
    await chooseItem(page, SOFA);
    await openBag(page);
    const button = page.getByTestId('pay');
    for (const block of ['start', 'center', 'end', 'nearest'] as const) {
      await button.evaluate((element, place) => {
        element.scrollIntoView({ behavior: 'instant', block: place });
      }, block);
      expect(await coveredPoints(button)).toEqual([]);
    }
    // Quem chega a cada controle pelo teclado o vê inteiro.
    const fields = page.getByTestId('payment-section').locator('input:visible, a:visible');
    expect(await fields.count()).toBeGreaterThan(4);
    for (const field of await fields.all()) {
      await field.focus();
      const hidden = await field.evaluate((element) => {
        const target = element.closest('label') ?? element;
        const { left, top, width, height } = target.getBoundingClientRect();
        const hit = document.elementFromPoint(left + width / 2, top + height / 2);
        return hit?.closest('app-pills') !== null;
      });
      expect(hidden).toBe(false);
    }
  });
}

test('fora da inicial, as pílulas viram Voltar ao site, Mochila e som', async ({ page }) => {
  for (const [path, place, controls] of [
    ['/mochila', 'bag', 3],
    ['/privacidade', 'page', 4],
    ['/termos', 'page', 4],
    ['/rota-que-nao-existe', 'page', 4],
  ] as const) {
    await page.goto(path);
    const pills = page.getByTestId('pills');
    await expect(pills).toHaveAttribute('data-place', place);
    await expect(navigation(page).getByRole('link')).toHaveCount(place === 'bag' ? 1 : 2);
    await expect(navigation(page).getByRole('link', { name: 'Voltar ao site' })).toBeVisible();
    await expect(page.getByTestId('bag-pill')).toHaveCount(place === 'bag' ? 0 : 1);
    await expect(page.getByRole('region', { name: 'Som' }).getByRole('button')).toHaveCount(2);
    await expect(pills.locator('a, button')).toHaveCount(controls);
    for (const control of await pills.locator('a, button').all()) {
      await expect(control).toBeInViewport({ ratio: 1 });
      const box = await control.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByRole('banner')).toHaveCount(0);
  }
});

test('Voltar ao site devolve o convidado à seção de onde saiu', async ({ page }) => {
  await enter(page, '/mural');
  await expectActive(page, 'Mural');
  await openBag(page);
  await navigation(page).getByRole('link', { name: 'Voltar ao site' }).click();
  await expect(page.getByRole('heading', { name: 'Hall da Fama' })).toBeInViewport();
  await expectActive(page, 'Mural');
  await expect(page.getByTestId('press-start')).toHaveCount(0);
});
