import { expect, type Page, test } from '@playwright/test';

import { enter, gate, mockCatalog, startButton } from './support';

/** Texto que só existe na biblioteca de música. */
const TONE = 'Tone.js';
const SCRIPT = /["'`]\.\/([\w-]+\.js)["'`]/g;

/** Anota cada AudioContext criado e cada nota que começa a soar. */
async function watchSound(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const contexts: AudioContext[] = [];
    const notes = { started: 0 };
    Object.assign(window, { sound: { contexts, notes } });
    window.AudioContext = new Proxy(AudioContext, {
      construct(target, args, newTarget) {
        const context = Reflect.construct(target, args, newTarget) as AudioContext;
        contexts.push(context);
        return context;
      },
    });
    const prototype = AudioScheduledSourceNode.prototype;
    prototype.start = new Proxy(prototype.start, {
      apply(target, node, args) {
        notes.started += 1;
        Reflect.apply(target, node, args);
      },
    });
  });
}

/** Situação de cada AudioContext da página e se alguma nota já foi tocada. */
async function sound(page: Page): Promise<{ states: string[]; playing: boolean }> {
  return page.evaluate(() => {
    const { contexts, notes } = Reflect.get(window, 'sound') as {
      contexts: AudioContext[];
      notes: { started: number };
    };
    return { states: contexts.map(({ state }) => state), playing: notes.started > 0 };
  });
}

const SILENCE = { states: [], playing: false };
const MUSIC = { states: ['running'], playing: true };

/** Endereços dos scripts pedidos que trazem o Tone.js, com espera pelas leituras pendentes. */
function collectTone(page: Page): {
  readonly found: string[];
  readonly flush: () => Promise<void>;
} {
  const found: string[] = [];
  const pending: Promise<void>[] = [];
  page.on('response', (response) => {
    if (response.url().endsWith('.js')) {
      pending.push(
        response
          .text()
          .then((code) => {
            if (code.includes(TONE)) {
              found.push(response.url());
            }
          })
          .catch((error: unknown) => {
            if (!page.isClosed()) {
              throw error;
            }
          }),
      );
    }
  });
  return {
    found,
    flush: async () => {
      await Promise.all(pending);
    },
  };
}

function heading(page: Page, name: string): ReturnType<Page['getByRole']> {
  return page.getByRole('heading', { name, exact: true });
}

for (const path of ['/', '/lojinha', '/mural', '/#mural', '/#lojinha', '/#secao-cozinha']) {
  test(`${path} abre na tela PRESS START, que cobre e trava o resto`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('dialog', { name: 'JOHN & LAILA • 29/05/2027' })).toBeVisible();
    await expect(gate(page).getByText('Ligue o som para a experiência completa')).toBeVisible();
    await expect(startButton(page)).toBeFocused();

    await expect(page.getByTestId('pills')).toBeHidden();
    await expect(page.getByTestId('site-footer')).toBeHidden();
    const viewport = page.viewportSize();
    expect(await gate(page).boundingBox()).toEqual({ x: 0, y: 0, ...viewport });

    // Um toque em qualquer ponto da tela cai no PRESS START, e nenhum controle de fora aceita foco.
    const leaks = await page.evaluate(() => {
      const overlay = document.querySelector('[data-testid="press-start"]');
      const through: string[] = [];
      for (let column = 1; column < 10; column += 1) {
        for (let row = 1; row < 10; row += 1) {
          const x = (innerWidth * column) / 10;
          const y = (innerHeight * row) / 10;
          if (!overlay?.contains(document.elementFromPoint(x, y))) {
            through.push(`clique em ${x},${y}`);
          }
        }
      }
      const controls = document.querySelectorAll<HTMLElement>('a, button, input, [tabindex]');
      const outside = [...controls].filter((control) => !overlay?.contains(control));
      for (const control of outside) {
        control.focus();
        // O próprio <main> recebe o foco por código no Start; ele não é um controle.
        if (document.activeElement === control && control.id !== 'conteudo') {
          through.push(`foco em ${control.tagName} ${control.textContent.trim()}`);
        }
      }
      return { through, checked: outside.length };
    });
    expect(leaks.through).toEqual([]);
    expect(leaks.checked).toBeGreaterThan(5);
  });
}

test('Esc, Tab e clique no fundo não abrem a página', async ({ page }) => {
  await page.goto('/lojinha');
  await expect(startButton(page)).toBeFocused();
  for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Escape', 'ArrowDown', 'a']) {
    await page.keyboard.press(key);
    await expect(startButton(page)).toBeFocused();
  }
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.click(5, 5);
  await page.mouse.click(width / 2, height - 10);
  // Tempo de sobra para a tela sair, se algum desses gestos valesse como Start.
  await page.waitForTimeout(1200);
  await expect(gate(page)).toBeVisible();
  await expect(startButton(page)).toBeEnabled();
  await expect(page.getByTestId('pills')).toBeHidden();
  // Depois do clique no fundo o teclado volta para o botão.
  await page.keyboard.press('Tab');
  await expect(startButton(page)).toBeFocused();
});

for (const key of ['Enter', 'Space']) {
  test(`${key} abre a página, mesmo com o foco perdido`, async ({ page }) => {
    await page.goto('/');
    await expect(startButton(page)).toBeFocused();
    await page.mouse.click(5, 5);
    await expect(startButton(page)).not.toBeFocused();
    await page.keyboard.press(key);
    await expect(gate(page)).toHaveCount(0);
    await expect(page.getByTestId('pills')).toBeVisible();
    await expect(page.getByTestId('world')).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
}

test('recarregar depois do Start não mostra a tela nem por um instante', async ({ page }) => {
  await page.goto('/');
  await expect(startButton(page)).toBeEnabled();
  // Sem ter apertado Start, recarregar não é um atalho.
  await page.reload();
  await expect(startButton(page)).toBeEnabled();
  await startButton(page).click();
  await expect(gate(page)).toHaveCount(0);

  await page.addInitScript(() => {
    const look = (): void => {
      const overlay = document.querySelector('[data-testid="press-start"]');
      if (overlay && getComputedStyle(overlay).display !== 'none') {
        document.documentElement.dataset['flashed'] = '';
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.reload();
  await expect(gate(page)).toHaveCount(0);
  await expect(page.getByTestId('pills')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-flashed');
});

test('voltar pelo histórico não pede Start de novo, mas uma entrada nova pede', async ({
  page,
}) => {
  await enter(page);
  await page.getByTestId('bag-pill').click();
  await expect(heading(page, 'Sua Mochila')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('world')).toBeInViewport();
  await expect(gate(page)).toHaveCount(0);

  // Sai do app de verdade e volta com o botão do navegador.
  await page.goto('/api/catalog');
  await page.goBack();
  await expect(page.getByTestId('pills')).toBeVisible();
  await expect(gate(page)).toHaveCount(0);

  await page.goto('/mural');
  await expect(startButton(page)).toBeEnabled();
  await expect(page.getByTestId('pills')).toBeHidden();
});

for (const [path, title, pill] of [
  ['/mural', 'Hall da Fama', 'Mural'],
  ['/lojinha', 'Lojinha', 'Lojinha'],
  ['/#mural', 'Hall da Fama', 'Mural'],
  ['/#lojinha', 'Lojinha', 'Lojinha'],
] as const) {
  test(`${path} chega à seção depois do Start, com o foco no título`, async ({ page }) => {
    await enter(page, path);
    await expect(heading(page, title)).toBeFocused();
    await expect(heading(page, title)).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('world')).not.toBeInViewport();
    await expect(
      page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', {
        name: pill,
      }),
    ).toHaveAttribute('aria-current', 'true');
  });
}

test('o clique no Start liga o som na hora, com a música já baixada', async ({ page }) => {
  await watchSound(page);
  const tone = collectTone(page);
  await page.goto('/');
  await expect(startButton(page)).toBeEnabled();
  await expect.poll(() => tone.found.length).toBe(1);
  await tone.flush();
  expect(await sound(page)).toEqual(SILENCE);

  await startButton(page).click();
  await expect.poll(() => sound(page)).toEqual(MUSIC);
  await expect(gate(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mudo' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Música' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(tone.found).toHaveLength(1);
});

test('a biblioteca de música fica fora do pacote inicial', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const pending = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([\w-]+\.js)"/g)].map(
    ([, file]) => file ?? '',
  );
  expect(pending.length).toBeGreaterThan(0);
  const initial = new Set<string>();
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (initial.has(file)) {
      continue;
    }
    initial.add(file);
    const code = await (await request.get(`/${file}`)).text();
    expect(code.includes(TONE), file).toBe(false);
    // `import("./x.js")` é sob demanda; `from "./x.js"` e `import "./x.js"` chegam junto.
    const eager = code.replaceAll(/import\(["'`][^"'`]+["'`]/g, '');
    pending.push(...[...eager.matchAll(SCRIPT)].map(([, name]) => name ?? ''));
  }
});

test('Mudo é lembrado: a visita seguinte não baixa nem toca nada', async ({ page }) => {
  await watchSound(page);
  const initialTone = collectTone(page);
  await enter(page);
  await expect.poll(() => initialTone.found.length).toBe(1);
  await initialTone.flush();
  const [toneUrl] = initialTone.found;
  if (!toneUrl) {
    throw new Error('Chunk do Tone.js não encontrado na carga inicial');
  }
  const mute = page.getByRole('button', { name: 'Mudo' });
  const music = page.getByRole('button', { name: 'Música' });
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(music).toBeDisabled();
  await expect.poll(() => sound(page)).toEqual({ states: ['suspended'], playing: true });

  await page.reload();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');

  const requested: string[] = [];
  page.on('request', (request) => {
    requested.push(request.url());
  });
  await enter(page, '/mural');
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.waitForLoadState('networkidle');
  const resources = await page.evaluate(() =>
    performance.getEntriesByType('resource').map(({ name }) => name),
  );
  expect(requested).not.toContain(toneUrl);
  expect(resources).not.toContain(toneUrl);
  expect(await sound(page)).toEqual(SILENCE);

  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await expect(music).toBeEnabled();
  await expect.poll(() => sound(page)).toEqual(MUSIC);
});

test('Música desligada é lembrada ao recarregar, sem emudecer os efeitos', async ({ page }) => {
  await enter(page);
  const mute = page.getByRole('button', { name: 'Mudo' });
  const music = page.getByRole('button', { name: 'Música' });
  await music.click();
  await expect(music).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await expect(music).toHaveAttribute('aria-pressed', 'false');
  await expect(music).toBeEnabled();
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await music.click();
  await page.reload();
  await expect(music).toHaveAttribute('aria-pressed', 'true');
});

for (const path of ['/mochila', '/privacidade']) {
  test(`${path} aberta direto não tem PRESS START, e o som liga no primeiro toque`, async ({
    page,
  }) => {
    await watchSound(page);
    await page.goto(path);
    await expect(page.getByTestId('pills')).toBeVisible();
    await expect(gate(page)).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(await sound(page)).toEqual(SILENCE);
    await page.getByRole('heading', { level: 1 }).click();
    await expect.poll(() => sound(page)).toEqual(MUSIC);
  });
}

test('nada do passeio pelo site esbarra na política de segurança do navegador', async ({
  page,
}) => {
  const violations: string[] = [];
  await page.exposeFunction('reportViolation', (text: string) => violations.push(text));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const report = Reflect.get(window, 'reportViolation') as (text: string) => void;
      report(`${event.violatedDirective} ${event.blockedURI} ${event.sourceFile}`);
    });
  });
  await mockCatalog(page);
  await watchSound(page);
  await enter(page);
  await expect.poll(() => sound(page)).toEqual(MUSIC);
  for (const section of ['Mural', 'Lojinha']) {
    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: section })
      .click();
  }
  await page.getByRole('button', { name: 'Quero dar Sofá da Soneca Lendária' }).click();
  await page.getByTestId('confirm-item').click();
  await page.reload();
  await page.getByTestId('bag-pill').click();
  await expect(page.getByTestId('total')).toBeVisible();
  for (const path of ['/privacidade', '/termos', '/rota-que-nao-existe']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  expect(violations).toEqual([]);
});

for (const [name, viewport] of Object.entries({
  baixa: { width: 320, height: 568 },
  'em pé': { width: 360, height: 740 },
  deitada: { width: 740, height: 360 },
  larga: { width: 1280, height: 720 },
})) {
  test(`em tela ${name} os noivos não passam por trás dos textos`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(startButton(page)).toBeInViewport({ ratio: 1 });
    const hint = gate(page).getByText('Ligue o som para a experiência completa');
    await expect(hint).toBeInViewport({ ratio: 1 });
    const text = await hint.boundingBox();
    const couple = gate(page).locator('.actor');
    await expect(couple).toHaveCount(2);
    for (const actor of await couple.all()) {
      await expect(actor).toBeInViewport({ ratio: 0.9 });
      const top = (await actor.boundingBox())?.y ?? -1;
      expect((text?.y ?? Infinity) + (text?.height ?? 0)).toBeLessThanOrEqual(top);
    }
  });
}

test('se o JavaScript não chegar, a tela sai sozinha e não prende ninguém', async ({ page }) => {
  await page.route('**/*.js', (route) => route.abort());
  await page.goto('/');
  await expect(gate(page)).toBeVisible();
  await expect(gate(page)).toBeHidden({ timeout: 15_000 });
  await expect(page.getByTestId('pills')).toBeVisible();
});

test('na fonte dos títulos, o C não parece O e o 2 não parece 8', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const date = document.querySelector('[data-testid="press-start"] .date');
    if (!date) {
      throw new Error('data não encontrada');
    }
    const font = `100px ${getComputedStyle(date).fontFamily}`;
    const faces = await document.fonts.load(font, 'CO2817');
    const loadedJersey = faces.some(
      (face) => face.status === 'loaded' && face.family.includes('Jersey 10'),
    );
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
    const pairs = ['CO', '28', '17'].map((pair) => {
      const [first = [], second = []] = Array.from(pair, ink);
      const shared = first.filter((on, pixel) => on && second[pixel]).length;
      const total = first.filter((on, pixel) => on || second[pixel]).length;
      return { pair, total, overlap: total === 0 ? Number.NaN : shared / total };
    });
    return { loadedJersey, pairs };
  });
  expect(result.loadedJersey).toBe(true);
  for (const { pair, total, overlap } of result.pairs) {
    expect(total, pair).toBeGreaterThan(0);
    expect(overlap, pair).toBeLessThanOrEqual(0.85);
  }
});
