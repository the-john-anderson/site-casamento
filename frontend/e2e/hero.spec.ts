import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';

const FRAME = /\/assets\/scroll-world\/frame_\d+\.webp$/;
const MUSIC = /\/assets\/audio\/bgm-pokemart\.ogg$/;

function collectRequests(page: Page, pattern: RegExp): Set<string> {
  const urls = new Set<string>();
  page.on('request', (request) => {
    if (pattern.test(request.url())) {
      urls.add(request.url());
    }
  });
  return urls;
}

function overlay(page: Page): Locator {
  return page.getByTestId('press-start');
}

function finale(page: Page): Locator {
  return page.getByRole('heading', { level: 1, name: 'John & Laila • 29 de Maio de 2027' });
}

function shopHeading(page: Page): Locator {
  return page.locator('#lojinha h2').first();
}

async function start(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /press start/i }).click();
  await expect(overlay(page)).toHaveCount(0);
}

/** Rola até uma fração (0 a 1) da história. */
async function scrollStory(page: Page, ratio: number): Promise<void> {
  await page.evaluate((fraction) => {
    const stage = document.querySelector<HTMLElement>('app-scroll-world [data-act]');
    const track = stage?.parentElement;
    if (!stage || !track) {
      throw new Error('scroll-world não encontrado');
    }
    const distance = track.offsetHeight - stage.offsetHeight;
    window.scrollTo({ top: distance * fraction, behavior: 'instant' });
  }, ratio);
}

test('Press Start prende o foco, abre pelo teclado e é lembrado na sessão', async ({ page }) => {
  const music = collectRequests(page, MUSIC);
  await page.goto('/');
  const startButton = page.getByRole('button', { name: /press start/i });
  const quietButton = page.getByRole('button', { name: 'Começar sem som' });
  await expect(page.getByRole('dialog', { name: 'John & Laila' })).toBeFocused();
  for (const button of [startButton, quietButton, startButton]) {
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
  }
  expect([...music]).toEqual([]);

  const musicResponse = page.waitForResponse(MUSIC);
  await page.keyboard.press('Enter');
  await expect(overlay(page)).toHaveCount(0);
  expect((await musicResponse).ok()).toBe(true);

  await page.reload();
  await expect(overlay(page)).toHaveCount(0);
});

test('em tela baixa o cenário do Press Start não passa por trás dos textos', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  const hint = await overlay(page).getByText('Toque na tela').boundingBox();
  const scene = await overlay(page).locator('app-title-scene').boundingBox();
  expect((hint?.y ?? Infinity) + (hint?.height ?? 0)).toBeLessThanOrEqual(scene?.y ?? 0);
});

test('Começar sem som não baixa a trilha e fica mudo na próxima visita', async ({ page }) => {
  const music = collectRequests(page, MUSIC);
  await page.goto('/');
  await page.getByRole('button', { name: 'Começar sem som' }).click();
  await expect(overlay(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Mudo' })).toHaveAttribute('aria-pressed', 'true');
  expect([...music]).toEqual([]);
});

test('a rolagem conta os três atos no canvas e termina na lojinha', async ({ page }) => {
  await start(page);
  const stage = page.locator('app-scroll-world [data-act]');
  const canvas = stage.locator('canvas');
  await expect(canvas).toHaveAttribute('data-frame', '0');
  await expect(stage).toHaveAttribute('data-act', '0');

  await scrollStory(page, 0.42);
  await expect(stage).toHaveAttribute('data-act', '1');
  await expect(page.getByRole('heading', { name: /um joelho no chão/i })).toBeInViewport();

  await scrollStory(page, 1);
  await expect(stage).toHaveAttribute('data-act', '2');
  await expect(canvas).toHaveAttribute('data-frame', '71');
  await expect(finale(page)).toBeInViewport();
  await expect(page.getByTestId('skip-to-shop')).toBeHidden();

  const colours = await canvas.evaluate((element: HTMLCanvasElement) => {
    const { data } = element
      .getContext('2d')
      ?.getImageData(0, 0, element.width, element.height) ?? { data: [] };
    const seen = new Set<string>();
    for (let index = 0; index < data.length; index += 4 * 997) {
      seen.add(`${data[index]},${data[index + 1]},${data[index + 2]}`);
    }
    return seen.size;
  });
  expect(colours).toBeGreaterThan(3);

  const { violations } = await new AxeBuilder({ page })
    .include('app-scroll-world')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id }) => id)).toEqual([]);

  await page.getByTestId('enter-shop').click();
  await expect(shopHeading(page)).toBeFocused();
  await expect(shopHeading(page)).toBeInViewport();
});

test('o canvas para de desenhar quando a rolagem assenta', async ({ page }) => {
  await page.addInitScript(() => {
    const original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      const root = document.documentElement;
      root.dataset['draws'] = String(Number(root.dataset['draws'] ?? 0) + 1);
      Reflect.apply(original, this, args);
    };
  });
  await start(page);
  const canvas = page.locator('app-scroll-world canvas');
  await scrollStory(page, 1);
  await expect(canvas).toHaveAttribute('data-frame', '71');
  const draws = (): Promise<number> =>
    page.evaluate(() => Number(document.documentElement.dataset['draws']));
  const settled = await draws();
  expect(settled).toBeGreaterThan(3);
  await page.waitForTimeout(600);
  expect(await draws()).toBe(settled);
});

test('Pular para a lojinha leva a rolagem e o foco, e depois some', async ({ page }) => {
  await start(page);
  const skip = page.getByRole('link', { name: 'Pular para a lojinha' });
  await expect(skip).toBeVisible();
  const box = await skip.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await skip.click();
  await expect(shopHeading(page)).toBeFocused();
  await expect(shopHeading(page)).toBeInViewport();
  await expect(skip).toBeHidden();
});

test('com Economia de dados baixa só uma amostra dos frames', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
  });
  const frames = collectRequests(page, FRAME);
  await start(page);
  await scrollStory(page, 1);
  await expect(page.locator('app-scroll-world canvas')).toHaveAttribute('data-frame', '71');
  await page.waitForLoadState('networkidle');
  expect(frames.size).toBeLessThanOrEqual(14);
});

for (const path of ['/lojinha', '/mural', '/#lojinha']) {
  test(`${path} não baixa a história que ficou para cima, e a retoma ao voltar`, async ({
    page,
  }) => {
    const frames = collectRequests(page, FRAME);
    await page.goto(path);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    await page.waitForLoadState('networkidle');
    expect(frames.size).toBeLessThanOrEqual(12);

    await scrollStory(page, 0);
    await expect(page.locator('app-scroll-world canvas')).toHaveAttribute('data-frame', '0');
    await expect.poll(() => frames.size).toBeGreaterThan(12);
  });
}

test('na fonte dos títulos, o C não parece O e o 2 não parece 8', async ({ page }) => {
  await page.goto('/');
  const overlaps = await page.evaluate(async () => {
    const date = document.querySelector('[data-testid="press-start"] .date');
    if (!date) {
      throw new Error('data não encontrada');
    }
    const font = `100px ${getComputedStyle(date).fontFamily}`;
    await document.fonts.load(font);
    const ink = (char: string): boolean[] => {
      const context = new OffscreenCanvas(200, 200).getContext('2d');
      if (!context) {
        throw new Error('sem canvas');
      }
      context.font = font;
      context.textAlign = 'center';
      context.fillText(char, 100, 150);
      const { data } = context.getImageData(0, 0, 200, 200);
      return Array.from(
        { length: data.length / 4 },
        (_, pixel) => (data[pixel * 4 + 3] ?? 0) > 127,
      );
    };
    // Fração da tinta que os dois desenhos têm em comum: 1 seria o mesmo desenho.
    return ['CO', '28', '17'].map((pair) => {
      const [first = [], second = []] = Array.from(pair, ink);
      const shared = first.filter((on, pixel) => on && second[pixel]).length;
      const total = first.filter((on, pixel) => on || second[pixel]).length;
      return { pair, overlap: shared / total };
    });
  });
  expect(overlaps.filter(({ overlap }) => overlap > 0.85)).toEqual([]);
});

test.describe('movimento reduzido', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('"Pular para a lojinha" fica na primeira cena e não cobre o botão do altar', async ({
    page,
  }) => {
    await start(page);
    const skip = page.getByTestId('skip-to-shop');
    await expect(skip).toBeInViewport({ ratio: 1 });
    const enter = page.getByTestId('enter-shop');
    await enter.scrollIntoViewIfNeeded();
    await expect(skip).not.toBeInViewport();
    const box = await enter.boundingBox();
    // Um clique perto da ponta direita, onde a pílula ficava por cima.
    await enter.click({ position: { x: (box?.width ?? 0) - 24, y: (box?.height ?? 0) / 2 } });
    await expect(shopHeading(page)).toBeFocused();
  });

  test('mostra três cenas paradas, sem canvas nem sequência de frames', async ({ page }) => {
    const frames = collectRequests(page, FRAME);
    await start(page);
    await expect(page.locator('app-scroll-world canvas')).toBeHidden();
    for (const image of await page.locator('app-scroll-world img').all()) {
      await image.scrollIntoViewIfNeeded();
      await expect(image).toBeVisible();
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBeGreaterThan(0);
    }
    await expect(finale(page)).toBeVisible();
    expect(frames.size).toBeLessThanOrEqual(4);
  });
});

test.describe('sem JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('a história aparece inteira e o overlay não prende ninguém', async ({ page }) => {
    await page.goto('/');
    await expect(overlay(page)).toBeHidden();
    await expect(page.getByRole('heading', { name: /era uma vez/i })).toBeVisible();
    await expect(finale(page)).toBeVisible();
    await page.getByTestId('enter-shop').click();
    await expect(page.locator('#lojinha')).toBeInViewport();
  });
});
