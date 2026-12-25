import { expect, type Locator, type Page, test } from '@playwright/test';

import { PRIVACY_VERSION } from '../src/app/core/legal/legal';
import {
  CARDS,
  chooseCard,
  chooseItem,
  confirmPayment,
  CPF,
  enter,
  expectHealthy,
  expectNoTrace,
  expectSerious,
  fillCard,
  fillPayer,
  followPage,
  openBag,
  orderIdOf,
  PAYER,
  pay,
  writeMessage,
} from './support';

const DINNER = 'Jantar Chique com Porção Minúscula';
const KEYBOARD = 'Teclado Mecânico Acorda-Vizinho (Switch Azul)';

interface SentOrder {
  readonly key: string | undefined;
  readonly status: number;
  readonly orderId: unknown;
}

/** O servidor recebe todos os envios; o navegador só não fica sabendo do primeiro. */
async function loseFirstAnswer(page: Page): Promise<readonly SentOrder[]> {
  const sent: SentOrder[] = [];
  await page.route('**/api/orders', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { readonly id?: unknown };
    sent.push({
      key: route.request().headers()['idempotency-key'],
      status: response.status(),
      orderId: body.id,
    });
    await (sent.length === 1 ? route.abort('connectionreset') : route.fulfill({ response }));
  });
  return sent;
}

/** Conta os pedidos que saíram do navegador, sem mexer neles. */
function countOrders(page: Page): () => number {
  let count = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/orders') {
      count += 1;
    }
  });
  return () => count;
}

async function bagWith(page: Page, item: string, amount: string): Promise<void> {
  await chooseItem(page, item, amount);
  await openBag(page);
}

/** O texto do bloco de pagamento sem o selo da bandeira, que só diz o nome dela. */
async function textWithoutBadge(block: Locator): Promise<string> {
  return block.evaluate((element) => {
    const copy = element.cloneNode(true) as HTMLElement;
    copy.querySelector('[data-testid="card-brand"]')?.remove();
    return copy.textContent;
  });
}

test.beforeEach(async ({ page }) => {
  await enter(page, '/lojinha');
});

test.describe('bloco de pagamento', () => {
  test('é sério no Pix, no cartão e nos erros, com selo de segurança e avisos de dados', async ({
    page,
  }) => {
    const orders = countOrders(page);
    await bagWith(page, DINNER, '50');
    const block = page.getByTestId('payment-section');
    await expect(block.getByTestId('secure-note')).toHaveText(
      /Ambiente seguro com criptografia TLS • Processado via Asaas • Os dados do cartão não são\s+armazenados neste site/,
    );
    await expect(block).toContainText('Os itens são convertidos em dinheiro para John e Laila.');
    await expect(block).toContainText('Não há venda nem entrega de mercadorias.');
    await expect(block).toContainText(/Nome civil, CPF e e-mail são usados apenas para/);
    await expect(block).toContainText('Nunca aparecem no mural público.');
    await expectSerious(block);
    await expectHealthy(page);

    await page.getByTestId('pay').click();
    await expect(page.getByTestId('problems')).toBeFocused();
    await expectSerious(block);
    await expectHealthy(page);

    await chooseCard(page);
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('problems')).toContainText('Informe o número do cartão.');
    await expectSerious(block);
    await expectHealthy(page);
    expect(orders()).toBe(0);
  });

  test('o recado fica fora do formulário: Enter no apelido não paga nada', async ({ page }) => {
    const orders = countOrders(page);
    await bagWith(page, DINNER, '50');
    await writeMessage(page, 'common', 'Felicidades!', 'Tia do Enter');
    await fillPayer(page);
    await page.getByTestId('nickname').getByRole('textbox').press('Enter');
    await expect(page.getByTestId('payment-section').getByTestId('message-fields')).toHaveCount(0);
    // Espera curta de propósito: a prova é que nada acontece.
    await page.waitForTimeout(500);
    expect(orders()).toBe(0);
    await expect(page).toHaveURL(/\/mochila$/);
  });

  test('sem o aceite não há pagamento, e ler os documentos não perde a Mochila', async ({
    page,
    context,
  }) => {
    const orders = countOrders(page);
    await bagWith(page, DINNER, '50');
    await fillPayer(page);
    const consent = page.getByRole('checkbox', { name: /^Li e aceito os Termos de Uso/ });
    await consent.uncheck();
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('problems')).toContainText(
      'aceite os Termos de Uso e a Política de Privacidade',
    );
    await expect(consent).toHaveAttribute('aria-invalid', 'true');
    expect(orders()).toBe(0);

    const block = page.getByTestId('payment-section');
    for (const [link, content] of [
      [/^Termos de Uso/, 'terms-page'],
      [/^Política de Privacidade/, 'privacy-page'],
    ] as const) {
      const opened = context.waitForEvent('page');
      await block.getByRole('link', { name: link }).click();
      const document = await opened;
      await expect(document.getByTestId(content)).toBeVisible();
      await expect(document.getByTestId('bag-pill')).toHaveAccessibleName('Mochila, 1 presente');
      await document.close();
    }
    await expect(page.getByTestId('bag-line')).toHaveCount(1);
    await expect(page.getByLabel('Nome completo do pagador')).toHaveValue(PAYER.name);
    await expect(consent).not.toBeChecked();

    await consent.check();
    const body = await pay(page);
    expect(body.privacy_version).toBe(PRIVACY_VERSION);
    await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  });

  test('se os documentos mudaram, o servidor recusa sem cobrar e pede novo aceite', async ({
    page,
  }) => {
    await page.route('**/api/orders', async (route) => {
      const body = route.request().postDataJSON() as object;
      await route.continue({ postData: { ...body, privacy_version: '2026-01-01' } });
    });
    await bagWith(page, DINNER, '50');
    await fillPayer(page);
    await page.getByTestId('pay').click();
    const problems = page.getByTestId('problems');
    await expect(problems).toContainText(
      'Os Termos de Uso e a Política de Privacidade foram atualizados',
    );
    await expect(problems).toContainText('Este envio não foi cobrado.');
    await expect(problems).toBeFocused();
    await expect(page.getByTestId('accept-terms')).not.toBeChecked();
    await expectSerious(page.getByTestId('payment-section'));
    await expectHealthy(page);
    await page.getByRole('button', { name: 'Recarregar a página' }).click();
    await expect(problems).toHaveCount(0);
    await expect(page.getByTestId('bag-line')).toHaveCount(1);
    await expect(page.getByTestId('unresolved')).toHaveCount(0);
  });
});

test.describe('bandeira e parcelas', () => {
  test('a bandeira aparece enquanto se digita, e as parcelas acompanham', async ({ page }) => {
    await bagWith(page, KEYBOARD, '300');
    await chooseCard(page);
    const number = page.getByLabel('Número do cartão');
    const badge = page.getByTestId('card-brand');
    const options = page.getByLabel('Parcelas').locator('option');
    await expect(badge).toBeEmpty();
    await expect(options).toHaveCount(21);
    await expect(options.last()).toHaveText(/^\s*21x de R\$\s14,28 sem juros\s*$/);

    for (const [prefix, name, most] of [
      ['4', 'Visa', 21],
      ['5', null, 21],
      ['55', 'Mastercard', 21],
      ['2221', 'Mastercard', 21],
      ['2720', 'Mastercard', 21],
      ['636297', 'Elo', 12],
      // Começa com 4, como Visa, mas é uma faixa da Elo.
      ['401178', 'Elo', 12],
      ['34', 'Amex', 12],
      ['37', 'Amex', 12],
      ['606282', 'Hipercard', 12],
      ['384100', 'Hipercard', 12],
    ] as const) {
      await number.fill('');
      await number.pressSequentially(prefix);
      await (name === null
        ? expect(badge, prefix).toBeEmpty()
        : expect(badge, prefix).toHaveText(`Bandeira identificada: ${name}`));
      await expect(options, prefix).toHaveCount(most);
    }
    await number.fill('');
    await expect(badge).toBeEmpty();
    await expect(options).toHaveCount(21);
  });

  for (const [name, number] of [
    ['Amex', CARDS.amex],
    ['Elo', CARDS.elo],
    ['Hipercard', CARDS.hipercard],
  ] as const) {
    test(`${name}: 18x vira 12x em silêncio, sem texto sobre bandeira, e o pagamento passa`, async ({
      page,
    }) => {
      await bagWith(page, KEYBOARD, '300');
      await fillPayer(page);
      await chooseCard(page);
      const select = page.getByLabel('Parcelas');
      const block = page.getByTestId('payment-section');
      await select.selectOption('18');
      await expect(block).toContainText(/Cartão de crédito, 18x de R\$\s16,66 sem juros/);
      await fillCard(page, number);
      await expect(select).toHaveValue('12');
      await expect(select.locator('option')).toHaveCount(12);
      await expect(block).toContainText(/Cartão de crédito, 12x de R\$\s25,00 sem juros/);
      expect(await textWithoutBadge(block)).not.toMatch(
        /bandeira|visa|master|\belo\b|amex|american|hipercard|18x|21x/i,
      );
      await expect(page.getByTestId('problems')).toHaveCount(0);
      await expectSerious(block);
      await expectHealthy(page);

      const body = await pay(page);
      expect(body.payment.installments).toBe(12);
      await confirmPayment(page);
      await expect(page.locator('app-level-up')).toContainText('em 12x sem juros');
    });
  }

  for (const [name, number] of [
    ['Visa', CARDS.visa],
    ['Mastercard', CARDS.mastercard],
  ] as const) {
    test(`${name} fecha em 21x sem juros`, async ({ page }) => {
      await bagWith(page, KEYBOARD, '300');
      await fillPayer(page);
      await chooseCard(page);
      // Escolhe antes de digitar o número: a escolha continua valendo com ele completo.
      await page.getByLabel('Parcelas').selectOption('21');
      await fillCard(page, number);
      await expect(page.getByLabel('Parcelas')).toHaveValue('21');
      const body = await pay(page);
      expect(body.payment.installments).toBe(21);
      await expect(
        page.getByRole('heading', { name: 'Processando pagamento no cartão' }),
      ).toBeFocused();
      await expectSerious(page.getByTestId('order-pending'));
      await expectHealthy(page);
      await confirmPayment(page);
      await expect(page.locator('app-level-up')).toContainText('em 21x sem juros');
    });
  }

  test('cartão aprovado em 3 vezes', async ({ page }) => {
    await bagWith(page, KEYBOARD, '300');
    await fillPayer(page);
    await chooseCard(page);
    await fillCard(page, CARDS.visa);
    await page.getByLabel('Parcelas').selectOption('3');
    await expect(page.getByLabel('Parcelas')).toContainText('3x de R$\u00a0100,00 sem juros');
    await expectHealthy(page);
    const body = await pay(page);
    expect(body.payment.installments).toBe(3);
    await confirmPayment(page);
    await expect(page.locator('app-level-up')).toContainText('em 3x sem juros');
  });

  test('a parcela nunca fica abaixo do mínimo do banco', async ({ page }) => {
    await bagWith(page, DINNER, '50');
    await chooseCard(page);
    const options = page.getByLabel('Parcelas').locator('option');
    await expect(options).toHaveCount(10);
    await expect(options.last()).toHaveText(/10x de R\$\s5,00 sem juros/);
  });

  test('quem força parcelas pela API é recusado pelo servidor, sem eco do cartão', async ({
    request,
  }) => {
    const send = (number: string, installments: number) =>
      request.post('/api/orders', {
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        data: {
          immortal_tier: 'none',
          message: null,
          nickname: null,
          privacy_version: PRIVACY_VERSION,
          lines: [{ item_id: 'teclado-barulhento', amount: '300.00' }],
          payer: { full_name: PAYER.name, cpf: CPF, email: PAYER.email },
          payment: {
            method: 'credit_card',
            installments,
            card: {
              holder_name: 'MARIA C TESTE',
              number,
              expiry_month: '12',
              expiry_year: '2040',
              cvv: number === CARDS.amex ? '1234' : '123',
            },
            billing: { postal_code: '01310100', address_number: '100', phone: '11999998888' },
          },
        },
      });
    for (const [number, installments] of [
      [CARDS.amex, 13],
      [CARDS.elo, 13],
      [CARDS.hipercard, 21],
      [CARDS.visa, 22],
    ] as const) {
      const refused = await send(number, installments);
      expect(refused.status()).toBe(422);
      expect(refused.headers()['content-type']).toContain('application/problem+json');
      const text = await refused.text();
      const problem = JSON.parse(text) as Record<string, unknown>;
      expect(problem).toMatchObject({ status: 422, instance: '/api/orders' });
      for (const field of ['title', 'detail', 'request_id', 'trace_id']) {
        expect(problem[field], field).toEqual(expect.stringMatching(/./));
      }
      if (installments <= 21) {
        expect(problem['type']).toBe('urn:pokemart:error:installments-invalid');
        expect(problem['detail']).toContain('12x');
      }
      for (const secret of [number, number.slice(0, 6), number.slice(-4), CPF, PAYER.email]) {
        expect(text).not.toContain(secret);
      }
    }
    // O limite é esse mesmo, não um a menos.
    expect((await send(CARDS.amex, 12)).status()).toBe(201);
    expect((await send(CARDS.mastercard, 21)).status()).toBe(201);
  });
});

test.describe('nunca cobrar duas vezes', () => {
  test('cartão fora do ar sem cobrar: o Pix segue direto, sem alarme', async ({ page }) => {
    const keys: (string | undefined)[] = [];
    await page.route('**/api/orders', async (route) => {
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length > 1) {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 503,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'urn:pokemart:error:payment-unavailable',
          title: 'Pagamento indisponível',
          status: 503,
          detail: 'O caixa da lojinha está fora do ar.',
          instance: '/api/orders',
          request_id: 'e2e',
          trace_id: 'e2e',
          not_charged: true,
        }),
      });
    });
    await bagWith(page, DINNER, '50');
    await fillPayer(page);
    await chooseCard(page);
    await fillCard(page, CARDS.visa);
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('problems')).toContainText('Nada foi cobrado');
    // O texto do servidor pode ter o humor da loja: no pagamento vale só o da tela.
    await expect(page.getByTestId('problems')).not.toContainText('caixa da lojinha');
    await expectSerious(page.getByTestId('payment-section'));
    await page.getByRole('button', { name: 'Trocar para Pix' }).click();
    await expect(page.getByTestId('unresolved')).toBeHidden();
    await page.getByTestId('pay').click();
    await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
    expect(new Set(keys).size).toBe(2);
  });

  test('cartão recusado: nada se perde e dá para trocar por Pix', async ({ page }) => {
    await bagWith(page, DINNER, '50');
    await fillPayer(page);
    await chooseCard(page);
    await fillCard(page, CARDS.declined);
    await page.getByTestId('pay').click();
    const problems = page.getByTestId('problems');
    await expect(problems).toContainText('Pagamento não autorizado');
    await expect(problems).toContainText('Nada foi cobrado');
    await expect(problems).toBeFocused();
    await expect(problems).toBeInViewport();
    await expectSerious(page.getByTestId('payment-section'));
    await expect(page.getByLabel('Número do cartão')).toHaveValue('');
    await expect(page.getByLabel('Código CVV')).toHaveValue('');
    await expect(page.getByTestId('bag-line')).toHaveCount(1);
    await page.getByRole('button', { name: 'Trocar para Pix' }).click();
    await page.getByTestId('pay').click();
    await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  });

  test('resposta perdida, página recarregada e os mesmos dados: um pedido só', async ({ page }) => {
    const sent = await loseFirstAnswer(page);
    await bagWith(page, KEYBOARD, '300');
    await fillPayer(page);
    await chooseCard(page);
    await fillCard(page, CARDS.visa);
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('problems')).toContainText('não cobra duas vezes');
    await expectSerious(page.getByTestId('payment-section'));

    await page.reload();
    await expect(page.getByTestId('unresolved')).toContainText('Ela pode ter sido cobrada');
    await expectSerious(page.getByTestId('payment-section'));
    await expectHealthy(page);
    await fillPayer(page);
    await chooseCard(page);
    await fillCard(page, CARDS.visa);
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/pedido\/[\da-f-]{36}$/);

    expect(sent).toHaveLength(2);
    expect(sent.map(({ status }) => status)).toEqual([201, 201]);
    expect(new Set(sent.map(({ key }) => key)).size).toBe(1);
    expect(new Set(sent.map(({ orderId }) => orderId)).size).toBe(1);
    expect(orderIdOf(page)).toBe(sent[0]?.orderId);
  });

  test('resposta perdida e outros dados: só cobra de novo com escolha explícita', async ({
    page,
  }) => {
    const sent = await loseFirstAnswer(page);
    await bagWith(page, DINNER, '50');
    await fillPayer(page);
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('problems')).toContainText('não cobra duas vezes');

    await page.reload();
    await fillPayer(page);
    await page.getByLabel('Nome completo do pagador').fill('Outra Pessoa de Teste');
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('problems')).toContainText('pode ter sido cobrada');
    await expect(page.getByTestId('problems')).toBeFocused();
    await expectSerious(page.getByTestId('payment-section'));
    await expectHealthy(page);
    expect(sent.map(({ status }) => status)).toEqual([201, 409]);

    await page.getByTestId('pay-anyway').click();
    await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
    expect(sent.map(({ status }) => status)).toEqual([201, 409, 201]);
    expect(sent[1]?.key).toBe(sent[0]?.key);
    expect(sent[2]?.key).not.toBe(sent[0]?.key);
  });

  test('dois cliques no botão de pagar mandam um pedido só', async ({ page }) => {
    const orders = countOrders(page);
    await bagWith(page, DINNER, '50');
    await fillPayer(page);
    await page.getByTestId('pay').dblclick();
    await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
    expect(orders()).toBe(1);
  });
});

test.describe('dados do pagador no navegador', () => {
  test('cartão, CPF e e-mail não ficam guardados, nem na URL, nem no console', async ({ page }) => {
    const trail = followPage(page);
    await bagWith(page, KEYBOARD, '300');
    await fillPayer(page);
    await chooseCard(page);
    await fillCard(page, CARDS.visa);
    await expectNoTrace(page, trail);
    await page.getByTestId('pay').click();
    await expect(page).toHaveURL(/\/pedido\/[\da-f-]{36}$/);
    await expectNoTrace(page, trail);
    await confirmPayment(page);
    await expectNoTrace(page, trail);

    // Voltar não traz o formulário preenchido.
    await page.getByRole('link', { name: 'Voltar à lojinha' }).click();
    await bagWith(page, DINNER, '50');
    await chooseCard(page);
    for (const label of ['Nome completo do pagador', 'CPF', 'E-mail para o recibo']) {
      await expect(page.getByLabel(label)).toHaveValue('');
    }
    await expect(page.getByLabel('Número do cartão')).toHaveValue('');
    await expect(page.getByLabel('Código CVV')).toHaveValue('');
    await expect(page.getByTestId('accept-terms')).not.toBeChecked();
  });

  test('nem depois de uma cobrança sem resposta e de recarregar', async ({ page }) => {
    const trail = followPage(page);
    await loseFirstAnswer(page);
    await bagWith(page, KEYBOARD, '300');
    await fillPayer(page);
    await chooseCard(page);
    await fillCard(page, CARDS.mastercard);
    await page.getByTestId('pay').click();
    await expect(page.getByTestId('problems')).toContainText('não cobra duas vezes');
    await expectNoTrace(page, trail);
    await page.reload();
    await expect(page.getByTestId('unresolved')).toBeVisible();
    await expect(page.getByLabel('CPF')).toHaveValue('');
    await expectNoTrace(page, trail);
  });
});

test('apelido comprido sem espaços não alarga a página', async ({ page }) => {
  await bagWith(page, DINNER, '50');
  await writeMessage(page, 'legendary', 'K'.repeat(280), 'W'.repeat(40));
  // Do topo: no meio da rolagem as pílulas podem encobrir parte de um botão, e o axe acusa o tamanho.
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await expectHealthy(page);
});
