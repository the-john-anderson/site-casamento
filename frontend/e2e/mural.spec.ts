import { expect, type Locator, type Page, test } from '@playwright/test';

import {
  chooseItem,
  confirmPayment,
  enter,
  expectAccessible,
  fillPayer,
  openBag,
  orderIdOf,
  pay,
  PAYER,
  TIER_NAMES,
  type TierId,
  unique,
  writeMessage,
} from './support';

const LONG_WORD = 'parabéns'.repeat(30);
const XSS = '<img src=x onerror="document.title=1"><b>oi</b>';

function entry(n: number, extra: object = {}): object {
  return {
    id: `0198a5b2-2222-7000-8000-${String(n).padStart(12, '0')}`,
    nickname: `Convidado ${n}`,
    message: 'Felicidades para o casal!',
    item_names: ['Sofá da Soneca Lendária'],
    tier: 'common',
    published_at: new Date(Date.now() - n * 3_600_000).toISOString(),
    ...extra,
  };
}

const firstPage = {
  hall_of_fame: [
    entry(1, { nickname: 'Dona Dirce', tier: 'legendary', message: 'Que sejam muito felizes! 💍' }),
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

/** O brilho é o `::before` da moldura, que o Playwright não alcança com `toHaveCSS`. */
async function expectShine(
  frame: Locator,
  property: 'animationName' | 'animationPlayState',
  value: string | RegExp,
): Promise<void> {
  await expect
    .poll(() =>
      frame.evaluate((element, name) => getComputedStyle(element, '::before')[name], property),
    )
    .toMatch(value);
}

test('mostra o Hall da Fama acima do mural, com conteúdo de convidado só como texto', async ({
  page,
}) => {
  await mockMural(page);
  await enter(page, '/mural');
  const hall = page.getByTestId('hall-of-fame');
  const board = page.getByTestId('mural-board');
  await expect(hall.getByRole('heading', { name: 'Dona Dirce' })).toBeVisible();
  await expect(board.getByRole('heading', { name: XSS })).toBeVisible();
  await expect(board.locator('b, img[src="x"]')).toHaveCount(0);

  const hallBox = await hall.boundingBox();
  const boardBox = await board.boundingBox();
  expect(hallBox?.y ?? Infinity).toBeLessThan(boardBox?.y ?? 0);
  await expect(page.locator('app-mural')).not.toContainText(/R\$|%/);
});

test('palavra gigante e emoji não estouram o layout', async ({ page }) => {
  await mockMural(page);
  await enter(page, '/mural');
  await expect(page.getByTestId('mural-board')).toContainText(LONG_WORD);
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
  await enter(page, '/mural');
  const more = page.getByRole('button', { name: 'Ver mais recados' });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Primo atrasado' })).toBeVisible();
  await expect(more).toBeHidden();
  await expect(page.getByText(/^\s*Fim do mural\./)).toBeFocused();
});

test('é acessível e fica parado com movimento reduzido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockMural(page);
  await enter(page, '/mural');
  const holo = page.locator('.holo');
  await expect(holo).toHaveCount(1);
  await expectShine(holo, 'animationName', 'none');
  await expect(page.getByRole('button', { name: 'Pausar animações' })).toHaveCount(0);
  await expectAccessible(page, 'app-mural');
});

test('o brilho holográfico só corre na tela e some ao sair dela', async ({ page }) => {
  await mockMural(page);
  await enter(page, '/mural');
  const holo = page.locator('.holo');
  await holo.scrollIntoViewIfNeeded();
  await expectShine(holo, 'animationName', /holo/);
  await expectShine(holo, 'animationPlayState', /running/);
  // Fora da tela ela nem existe: pausada, ainda prenderia uma camada da GPU por cartão.
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await expectShine(holo, 'animationName', 'none');
});

test('o convite do fim do mural chega à lojinha mesmo com o mural ainda carregando', async ({
  page,
}) => {
  let answer: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const many = Array.from({ length: 30 }, (_, index) => entry(100 + index));
  await page.route(/\/api\/mural(\?|$)/, async (route) => {
    await released;
    await route.fulfill({ json: { ...firstPage, entries: many, next_before: null } });
  });
  await enter(page, '/mural');
  await page.getByTestId('mural-cta').click();
  answer();
  await expect(page.getByRole('heading', { name: 'Lojinha', exact: true })).toBeFocused();
  await expect(page.getByTestId('mural-board').getByRole('listitem').nth(20)).toBeAttached();
  await expect
    .poll(() =>
      page.locator('#lojinha').evaluate((shop) => Math.abs(shop.getBoundingClientRect().top)),
    )
    .toBeLessThan(2);
});

test('explica a falha e se recupera', async ({ page }) => {
  let failing = true;
  await page.route(/\/api\/mural(\?|$)/, async (route) => {
    await (failing ? route.abort() : route.fulfill({ json: firstPage }));
  });
  await enter(page, '/mural');
  const section = page.locator('app-mural');
  await expect(section.getByRole('alert')).toContainText('Sem resposta do servidor');
  failing = false;
  await section.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(page.getByRole('heading', { name: 'Dona Dirce' })).toBeVisible();
  await expect(section.getByRole('alert')).toHaveCount(0);
});

test.describe('recado de verdade, do pedido ao mural', () => {
  const GIFT = { id: 'kit-ifood', name: 'Kit Emergência Queimei o Jantar', amount: '40' };
  const TIERS: readonly {
    readonly id: TierId;
    readonly price: string;
    readonly total: string;
    readonly place: string;
    readonly otherPlace: string;
  }[] = [
    {
      id: 'common',
      price: 'R$\u00a01,00',
      total: 'R$\u00a041,00',
      place: 'mural-board',
      otherPlace: 'hall-of-fame',
    },
    {
      id: 'gold',
      price: 'R$\u00a050,00',
      total: 'R$\u00a090,00',
      place: 'hall-of-fame',
      otherPlace: 'mural-board',
    },
    {
      id: 'legendary',
      price: 'R$\u00a0100,00',
      total: 'R$\u00a0140,00',
      place: 'hall-of-fame',
      otherPlace: 'mural-board',
    },
  ];

  /** O Hall mostra os 12 primeiros: com muitos imortais no banco, os outros ficam atrás do botão. */
  async function openWholeHall(page: Page, entry: Locator): Promise<void> {
    const more = page.getByRole('button', { name: /^Ver os \d+ imortais$/ });
    await expect(entry.or(more).first()).toBeVisible();
    if (await more.isVisible()) {
      await more.click();
    }
  }

  async function goToBagWithGift(page: Page): Promise<void> {
    await enter(page, '/lojinha');
    await chooseItem(page, GIFT.name, GIFT.amount);
    await openBag(page);
    await expect(page.getByTestId('total')).toHaveText('R$\u00a040,00');
  }

  /** Nada do que é público pode trazer o nome civil nem o e-mail de quem pagou. */
  async function expectPayerHidden(page: Page): Promise<void> {
    const order = await page.request.get(`/api/orders/${orderIdOf(page)}`);
    expect(order.status()).toBe(200);
    const mural = await page.request.get('/api/mural?limit=50');
    for (const text of [await order.text(), await mural.text()]) {
      expect(text).not.toContain(PAYER.name);
      expect(text).not.toContain(PAYER.email);
      expect(text).not.toMatch(/payer|cpf|full_name|52998224725/i);
    }
    expect(await mural.text()).not.toMatch(/R\$|%|amount|total|price/);
  }

  for (const { id, price, total, place, otherPlace } of TIERS) {
    for (const signed of [true, false]) {
      const who = signed ? 'com apelido' : 'sem apelido, como Anônimo';
      test(`${TIER_NAMES[id]} ${who}: soma ${price} e aparece no lugar certo`, async ({ page }) => {
        const nickname = signed ? unique('Lenda') : undefined;
        const message = unique('Que nunca falte pizza nesta casa.');
        await goToBagWithGift(page);
        await writeMessage(page, id, message, nickname);
        await expect(page.locator(`[data-tier="${id}"]`)).toContainText(`+ ${price}`);
        await expect(page.getByTestId('total')).toHaveText(total);
        await fillPayer(page);
        const body = await pay(page);
        expect(body).toMatchObject({
          immortal_tier: id,
          message,
          nickname: nickname ?? null,
        });
        await expect(page.getByTestId('order-pending')).toContainText(total);

        // Antes do pagamento o recado ainda não é público.
        expect(await (await page.request.get('/api/mural?limit=50')).text()).not.toContain(message);
        await confirmPayment(page);
        await expectPayerHidden(page);

        await page.getByRole('link', { name: 'Ver o mural' }).click();
        const entry = page
          .getByTestId(place)
          .getByRole('listitem')
          .filter({ hasText: message })
          .first();
        if (place === 'hall-of-fame') {
          await openWholeHall(page, entry);
          await expect(entry).toHaveAttribute('data-tier', id);
        }
        await expect(entry).toBeVisible();
        await expect(entry.getByRole('heading')).toHaveText(nickname ?? 'Anônimo');
        await expect(entry).toContainText(GIFT.name);
        await expect(page.getByTestId(otherPlace)).not.toContainText(message);
        const mural = page.locator('app-mural');
        await expect(mural).not.toContainText(/R\$|%/);
        await expect(mural).not.toContainText(PAYER.name);
        await expect(mural).not.toContainText(PAYER.email);
      });
    }
  }

  test('sem recado: nada a mais no preço, nenhum campo na tela e nada no mural', async ({
    page,
  }) => {
    await goToBagWithGift(page);
    const question = page.getByRole('group', {
      name: 'Deseja deixar um recado no mural dos noivos?',
    });
    await expect(question.getByRole('radio', { name: /^Não/ })).toBeChecked();
    await expect(question).toContainText('+ R$\u00a00,00');
    await expect(page.getByTestId('message-fields')).toHaveCount(0);
    await expect(page.getByLabel(/apelido no mural|Seu recado/)).toHaveCount(0);

    await fillPayer(page);
    const body = await pay(page);
    expect(body).toMatchObject({ immortal_tier: 'none', message: null, nickname: null });
    await confirmPayment(page);
    const orderId = orderIdOf(page);
    await expect(page.locator('app-level-up')).toContainText('R$\u00a040,00');
    await expect(page.locator('app-level-up')).not.toContainText(/mural|recado/i);
    await expect(page.getByRole('link', { name: 'Ver o mural' })).toHaveCount(0);

    // Só o painel liga recado e pedido: é por ele que dá para provar que nada foi publicado.
    const moderation = await page.request.get('/api/admin/mural?limit=50');
    const { entries } = (await moderation.json()) as {
      readonly entries: readonly { readonly order_id: string }[];
    };
    expect(entries.map(({ order_id }) => order_id)).not.toContain(orderId);
  });

  test('desistir do recado tira os campos, o adicional e o texto do pedido', async ({ page }) => {
    await goToBagWithGift(page);
    await writeMessage(page, 'legendary', 'Mudei de ideia.', 'Tio Indeciso');
    await expect(page.getByTestId('total')).toHaveText('R$\u00a0140,00');
    await page.getByRole('radio', { name: /^Não/ }).check();
    await expect(page.getByTestId('message-fields')).toHaveCount(0);
    await expect(page.getByTestId('total')).toHaveText('R$\u00a040,00');
    await fillPayer(page);
    const body = await pay(page);
    expect(body).toMatchObject({ immortal_tier: 'none', message: null, nickname: null });
    await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  });

  test('quem quer recado precisa escrever: sem texto, nada é enviado', async ({ page }) => {
    let orders = 0;
    page.on('request', (request) => {
      orders += request.method() === 'POST' && request.url().endsWith('/api/orders') ? 1 : 0;
    });
    await goToBagWithGift(page);
    await writeMessage(page, 'common', '   ');
    await fillPayer(page);
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('problems')).toContainText(
      'Escreva o seu recado ou escolha a opção Não.',
    );
    await expect(page.getByTestId('problems')).toBeFocused();
    expect(orders).toBe(0);
  });
});
