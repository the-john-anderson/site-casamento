import { expect, type Locator, type Page, test } from '@playwright/test';

import { enter, expectAccessible, gate } from './support';

/** Os 72 quadros, os desenhos provisórios e a trilha gravada que o site usava antes. */
const LEGACY = /\/assets\/(?:scroll-world|sprites|audio)\/|\.(?:ogg|mp3|m4a|mp4|webm)(?:\?|$)/;

const PHASES = [
  { phase: '1', ratio: 0.25, title: 'FASE 1-1: Praça da Vila do Sim', line: 'Modo cooperativo' },
  { phase: '2', ratio: 0.52, title: 'FASE 1-2: Mirante do Pôr do Sol', line: 'Um joelho no chão' },
  {
    phase: '3',
    ratio: 0.75,
    title: 'FASE 1-3: Altar das Estrelas',
    line: 'Próxima parada: o altar',
  },
] as const;

function finale(page: Page): Locator {
  return page.getByRole('heading', {
    level: 1,
    name: 'John & Laila • 29 de Maio de 2027 — STAGE CLEAR!',
  });
}

function muralHeading(page: Page): Locator {
  return page.getByRole('heading', { name: 'Hall da Fama' });
}

function stage(page: Page): Locator {
  return page.locator('app-scroll-world .stage');
}

/** Rola até uma fração (0 a 1) da história. */
async function scrollStory(page: Page, ratio: number): Promise<void> {
  await page.getByTestId('world').evaluate((track: HTMLElement, fraction) => {
    const palco = track.firstElementChild as HTMLElement;
    const distance = track.offsetHeight - palco.offsetHeight;
    const top = track.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + distance * fraction, behavior: 'instant' });
  }, ratio);
}

/** Cores do desenho: quantas há em uma amostra e a média do céu, no quarto de cima. */
async function colours(canvas: Locator): Promise<{ seen: number; sky: number[] }> {
  return canvas.evaluate((element: HTMLCanvasElement) => {
    const { width, height } = element;
    const data = element.getContext('2d')?.getImageData(0, 0, width, height).data ?? [];
    const seen = new Set<string>();
    for (let index = 0; index < data.length; index += 4 * 97) {
      seen.add(`${data[index]},${data[index + 1]},${data[index + 2]}`);
    }
    const pixels = width * Math.floor(height / 4);
    const sky = [0, 0, 0];
    for (let index = 0; index < pixels * 4; index += 4) {
      for (const channel of [0, 1, 2]) {
        sky[channel] = (sky[channel] ?? 0) + (data[index + channel] ?? 0) / pixels;
      }
    }
    return { seen: seen.size, sky };
  });
}

/** Em que fração da história a página está. */
function storyProgress(page: Page): Promise<number> {
  return page.getByTestId('world').evaluate((track: HTMLElement) => {
    const palco = track.firstElementChild as HTMLElement;
    return -track.getBoundingClientRect().top / (track.offsetHeight - palco.offsetHeight);
  });
}

function distance(first: readonly number[], second: readonly number[]): number {
  return Math.hypot(...first.map((value, channel) => value - (second[channel] ?? 0)));
}

/** Conta cada chamada de desenho no canvas da história. */
async function countDraws(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counter = { draws: 0 };
    Object.assign(window, { counter });
    const prototype = CanvasRenderingContext2D.prototype;
    for (const method of ['drawImage', 'fillRect', 'putImageData'] as const) {
      Object.defineProperty(prototype, method, {
        value: new Proxy(prototype[method], {
          apply(target, context: CanvasRenderingContext2D, args) {
            // Os desenhos preparados fora da tela não contam.
            const { canvas } = context;
            if (
              canvas instanceof HTMLCanvasElement &&
              canvas.dataset['testid'] === 'world-canvas'
            ) {
              counter.draws += 1;
            }
            Reflect.apply(target, context, args);
          },
        }),
      });
    }
  });
}

function draws(page: Page): Promise<number> {
  return page.evaluate(() => (Reflect.get(window, 'counter') as { draws: number }).draws);
}

/** Dá tempo ao quadro já pedido e confere que nenhum outro vem depois dele. */
async function expectStill(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  const settled = await draws(page);
  expect(settled).toBeGreaterThan(3);
  await page.waitForTimeout(600);
  expect(await draws(page)).toBe(settled);
}

test('a rolagem conta as três fases no canvas, com céu próprio, e termina no mural', async ({
  page,
}) => {
  await enter(page);
  const world = page.getByTestId('world');
  const canvas = page.getByTestId('world-canvas');
  await expect(canvas).toHaveAttribute('aria-hidden', 'true');
  await expect(world).toHaveAttribute('data-phase', '1');
  await expect(stage(page)).toHaveAttribute('data-line', '0');
  await expect(page.getByText('Dois jogadores, uma praça')).toBeInViewport();

  const skies: number[][] = [];
  for (const { phase, ratio, title, line } of PHASES) {
    await scrollStory(page, ratio);
    await expect(world).toHaveAttribute('data-phase', phase);
    await expect(page.getByTestId('hud')).toHaveText(`FASE 1-${phase}`);
    await expect(page.getByRole('heading', { level: 2, name: title })).toBeAttached();
    const speech = page.locator('.dialogue').filter({ hasText: line });
    await expect(speech).toBeInViewport({ ratio: 1 });
    await expect(speech).toHaveCSS('opacity', '1');
    const { seen, sky } = await colours(canvas);
    expect(seen).toBeGreaterThan(20);
    skies.push(sky);
  }
  const [day = [], dusk = [], night = []] = skies;
  for (const [first, second] of [
    [day, dusk],
    [dusk, night],
    [day, night],
  ] as const) {
    expect(distance(first, second)).toBeGreaterThan(40);
  }

  await scrollStory(page, 1);
  await expect(world).toHaveAttribute('data-phase', '3');
  await expect(finale(page)).toBeInViewport();
  await expect(page.locator('.finale')).toHaveCSS('opacity', '1');
  await expect(page.locator('.finale').getByText('STAGE CLEAR!').first()).toBeInViewport();
  await expect(page.getByTestId('skip-story')).toHaveCSS('opacity', '0');
  await expectAccessible(page, 'app-scroll-world');

  await page.getByRole('link', { name: 'Ver o Mural de Recados' }).click();
  await expect(muralHeading(page)).toBeFocused();
  await expect(muralHeading(page)).toBeInViewport({ ratio: 1 });

  // Voltar para cima desfaz a história até a primeira fase.
  await scrollStory(page, 0);
  await expect(world).toHaveAttribute('data-phase', '1');
  await expect(stage(page)).toHaveAttribute('data-line', '0');
});

test('o placar enche conforme a história avança', async ({ page }) => {
  await enter(page);
  const fill = page.locator('.hud-fill');
  const scale = (): Promise<number> =>
    fill.evaluate((bar) => new DOMMatrix(getComputedStyle(bar).transform).a);
  expect(await scale()).toBe(0);
  await scrollStory(page, 0.5);
  await expect.poll(scale).toBeCloseTo(0.5, 1);
  await scrollStory(page, 1);
  await expect.poll(scale).toBe(1);
});

test('as pílulas não cobrem o placar, o atalho nem a fala', async ({ page }) => {
  await enter(page);
  for (const { ratio, line } of PHASES) {
    await scrollStory(page, ratio);
    const speech = page.locator('.dialogue').filter({ hasText: line });
    await expect(speech).toHaveCSS('opacity', '1');
    const layout = await page.evaluate((text) => {
      const box = (element: Element): DOMRect => element.getBoundingClientRect();
      const pills = [...document.querySelectorAll('app-pills .pill')].map(box);
      const parts = [
        ...document.querySelectorAll(
          '[data-testid="hud"], [data-testid="skip-story"], [data-testid="story-nav"]',
        ),
        ...[...document.querySelectorAll('.dialogue')].filter((node) =>
          node.textContent.includes(text),
        ),
      ];
      const covered = parts
        .filter((part) => {
          const { top, right, bottom, left } = box(part);
          return pills.some(
            (pill) =>
              pill.left < right && pill.right > left && pill.top < bottom && pill.bottom > top,
          );
        })
        .map((part) => part.textContent);
      return { pills: pills.length, parts: parts.length, covered };
    }, line);
    expect(layout.pills).toBe(3);
    expect(layout.parts).toBe(4);
    expect(layout.covered).toEqual([]);
  }
});

test('o canvas para de desenhar quando a rolagem assenta', async ({ page }) => {
  await countDraws(page);
  await enter(page);
  await scrollStory(page, 0.25);
  await expect(stage(page)).toHaveAttribute('data-line', '2');
  await expectStill(page);

  const before = await draws(page);
  await scrollStory(page, 0.4);
  await expect(page.getByTestId('world')).toHaveAttribute('data-phase', '2');
  expect(await draws(page)).toBeGreaterThan(before);
  await expectStill(page);
});

test('a festa do altar se mexe sozinha na tela e para fora dela', async ({ page }) => {
  await countDraws(page);
  await enter(page);
  await scrollStory(page, 1);
  await expect(stage(page)).toHaveAttribute('data-line', '7');
  const before = await draws(page);
  await expect.poll(() => draws(page)).toBeGreaterThan(before + 100);

  await page.locator('#lojinha').evaluate((shop) => {
    shop.scrollIntoView({ behavior: 'instant', block: 'start' });
  });
  await expect(page.getByTestId('world')).not.toBeInViewport();
  await expectStill(page);
});

test('com o mural rente ao topo da tela, a história não desenha mais nada', async ({ page }) => {
  await countDraws(page);
  await enter(page);
  await page.getByTestId('skip-story').click();
  await expect(muralHeading(page)).toBeFocused();
  await expect.poll(() => storyProgress(page)).toBeGreaterThanOrEqual(1);
  await expectStill(page);
});

test('clicar no balão não pula para o mural; Avançar e Voltar encenam cada balão até o final', async ({
  page,
}) => {
  await enter(page);
  await expect(stage(page)).toHaveAttribute('data-line', '0');

  // Regressão: clicar na parte de baixo do primeiro balão não pode acertar o CTA invisível do final.
  const firstDialogue = page.locator('.dialogue[data-line="0"]');
  const box = await firstDialogue.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) - 8,
  );
  await expect(stage(page)).toHaveAttribute('data-line', '0');
  await expect(muralHeading(page)).not.toBeInViewport();

  const prev = page.getByTestId('story-prev');
  const next = page.getByTestId('story-next');
  await expect(prev).toBeDisabled();
  await expect(next).toHaveText('Avançar');

  await next.click();
  await expect(stage(page)).toHaveAttribute('data-line', '1');
  await expect(stage(page)).toHaveAttribute('data-dir', 'forward');
  await expect(prev).toBeEnabled();

  await next.click();
  await expect(stage(page)).toHaveAttribute('data-line', '2');

  await prev.click();
  await expect(stage(page)).toHaveAttribute('data-line', '1');
  await expect(stage(page)).toHaveAttribute('data-dir', 'back');

  // Vai direto para a última fala e confirma que "Ver final" encena o STAGE CLEAR!.
  await scrollStory(page, 0.76);
  await expect(stage(page)).toHaveAttribute('data-line', '6');
  await expect(next).toHaveText('Ver final');
  await next.click();
  await expect(stage(page)).toHaveAttribute('data-line', '7');
  await expect(page.getByTestId('story-nav')).toBeHidden();
  await expect(page.getByTestId('enter-mural')).toBeInViewport({ ratio: 1 });
});

test('setas do teclado avançam e voltam a história uma cena por vez', async ({ page }) => {
  await enter(page);
  await expect(stage(page)).toHaveAttribute('data-line', '0');
  await page.keyboard.press('ArrowRight');
  await expect(stage(page)).toHaveAttribute('data-line', '1');
  await page.keyboard.press('ArrowDown');
  await expect(stage(page)).toHaveAttribute('data-line', '2');
  await page.keyboard.press('ArrowLeft');
  await expect(stage(page)).toHaveAttribute('data-line', '1');
});

test('girar o celular no meio da história não muda a cena', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  await scrollStory(page, 0.5);
  const line = page.locator('.stage[data-line="4"]');
  await expect(line).toBeVisible();
  for (const size of [
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await expect.poll(() => storyProgress(page)).toBeCloseTo(0.5, 2);
    await expect(page.getByTestId('world')).toHaveAttribute('data-phase', '2');
    await expect(line).toBeVisible();
  }
});

test('com 400% de zoom, a história vira texto corrido e as pílulas não cobrem nada', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await enter(page);
  await expect(page.getByTestId('world-canvas')).toBeHidden();
  const texts = page.locator('.dialogue, .finale');
  await expect(texts).toHaveCount(8);
  for (const text of await texts.all()) {
    await text.evaluate((element) => {
      element.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await expect(text).toHaveCSS('opacity', '1');
    const hit = await text.evaluate((element) => {
      const { left, width, top, height } = element.getBoundingClientRect();
      const shown = document.elementFromPoint(left + width / 2, top + height / 2);
      return shown !== null && element.contains(shown);
    });
    expect(hit).toBe(true);
    await expect(page.getByTestId('pills')).not.toBeInViewport();
  }
  const root = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(root).toBeLessThanOrEqual(320);
});

test('Pular para o Mural leva a rolagem e o foco', async ({ page }) => {
  await enter(page);
  const skip = page.getByRole('link', { name: 'Pular para o Mural' });
  await expect(skip).toBeInViewport({ ratio: 1 });
  expect((await skip.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await skip.click();
  await expect(muralHeading(page)).toBeFocused();
  await expect(muralHeading(page)).toBeInViewport({ ratio: 1 });
  await expect(skip).not.toBeInViewport();
});

test('pelo teclado, o atalho pula a história e o botão do altar aparece ao receber foco', async ({
  page,
}) => {
  await enter(page);
  await page.getByTestId('enter-mural').focus();
  await expect(stage(page)).toHaveAttribute('data-line', '7');
  await expect(page.getByTestId('enter-mural')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.finale')).toHaveCSS('opacity', '1');

  const skip = page.getByTestId('skip-story');
  await expect(skip).toHaveCSS('opacity', '0');
  await page.keyboard.press('Shift+Tab');
  await expect(skip).toBeFocused();
  await expect(skip).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(muralHeading(page)).toBeFocused();
});

test('nenhum pedido aos arquivos da versão antiga, do começo ao fim da página', async ({
  page,
}) => {
  const legacy: string[] = [];
  page.on('request', (request) => {
    if (LEGACY.test(request.url())) {
      legacy.push(request.url());
    }
  });
  await enter(page);
  for (const ratio of [0, 0.25, 0.5, 0.75, 1]) {
    await scrollStory(page, ratio);
  }
  for (const id of ['mural', 'lojinha']) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
  }
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
  await page.waitForLoadState('networkidle');
  expect(legacy).toEqual([]);
});

test.describe('movimento reduzido', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('mostra três cenas paradas e diferentes, com todas as falas e sem canvas animado', async ({
    page,
  }) => {
    await countDraws(page);
    await enter(page);
    await expect(page.getByTestId('world-canvas')).toBeHidden();
    await expect(page.getByTestId('hud')).toBeHidden();
    const scenes = page.locator('.still-canvas');
    await expect(scenes).toHaveCount(3);
    const skies: number[][] = [];
    for (const scene of await scenes.all()) {
      await scene.scrollIntoViewIfNeeded();
      await expect(scene).toBeVisible();
      await expect.poll(async () => (await colours(scene)).seen).toBeGreaterThan(20);
      const first = await colours(scene);
      skies.push(first.sky);
      // Tempo de sobra para uma partícula andar, se houvesse alguma.
      await page.waitForTimeout(300);
      expect(await colours(scene)).toEqual(first);
    }
    const [day = [], dusk = [], night = []] = skies;
    expect(distance(day, dusk)).toBeGreaterThan(40);
    expect(distance(dusk, night)).toBeGreaterThan(40);

    const lines = page.locator('.dialogue');
    await expect(lines).toHaveCount(7);
    for (const line of await lines.all()) {
      await expect(line).toBeVisible();
      await expect(line).toHaveCSS('opacity', '1');
    }
    await expect(finale(page)).toBeVisible();
    await expect(page.getByTestId('world')).toHaveAttribute('data-phase', '3');
    expect(await draws(page)).toBe(0);
    await expectAccessible(page, 'app-scroll-world');
  });

  test('o atalho fica na primeira cena e não cobre o botão do altar', async ({ page }) => {
    await enter(page);
    const skip = page.getByTestId('skip-story');
    await expect(skip).toBeInViewport({ ratio: 1 });
    const button = page.getByTestId('enter-mural');
    await button.scrollIntoViewIfNeeded();
    await expect(skip).not.toBeInViewport();
    const box = await button.boundingBox();
    // Um clique perto da ponta direita, onde o atalho antigo ficava por cima.
    await button.click({ position: { x: (box?.width ?? 0) - 24, y: (box?.height ?? 0) / 2 } });
    await expect(muralHeading(page)).toBeFocused();
    await expect(muralHeading(page)).toBeInViewport({ ratio: 1 });
  });
});

test.describe('sem JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('a história aparece inteira e o PRESS START não prende ninguém', async ({ page }) => {
    await page.goto('/');
    await expect(gate(page)).toBeHidden();
    for (const { title } of PHASES) {
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    }
    await expect(page.locator('.dialogue')).toHaveCount(7);
    for (const line of await page.locator('.dialogue').all()) {
      await expect(line).toBeVisible();
      await expect(line).toHaveCSS('opacity', '1');
    }
    // Sem canvas, quem ilustra cada cena é o desenho dos noivos.
    const couples = page.locator('.still-couple');
    await expect(couples).toHaveCount(3);
    for (const couple of await couples.all()) {
      await expect(couple).toBeVisible();
    }
    await expect(finale(page)).toBeVisible();
    await page.getByTestId('enter-mural').click();
    await expect(page.locator('#mural')).toBeInViewport();
    await expect(page).toHaveURL(/#mural$/);
  });
});
