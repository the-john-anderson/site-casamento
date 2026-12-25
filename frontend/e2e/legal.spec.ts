import { expect, type Locator, type Page, test } from '@playwright/test';

import {
  PRIVACY_VERSION,
  PRIVACY_VERSION_DATE,
  RETENTION_DEADLINE,
  WEDDING_DATE,
} from '../src/app/core/legal/legal';
import { chooseItem, collectErrors, enter, expectHealthy, mockCatalog } from './support';

const PAGES = [
  { path: '/privacidade', testId: 'privacy-page', title: 'Política de Privacidade' },
  { path: '/termos', testId: 'terms-page', title: 'Termos de Uso' },
] as const;

function section(page: Page, id: string): Locator {
  return page.locator(`section#${id}`);
}

/** Todos os trechos aparecem na seção, sem depender de quebra de linha. */
async function expectTexts(where: Locator, texts: readonly (RegExp | string)[]): Promise<void> {
  await expect(where).toBeVisible();
  for (const text of texts) {
    await expect(where).toContainText(text);
  }
}

for (const { path, testId, title } of PAGES) {
  test(`${path} abre direto, sem PRESS START, com versão, índice e acessível`, async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(path);
    await expect(page).toHaveTitle(new RegExp(title));
    await expect(page.getByTestId(testId)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.getByTestId('press-start')).toHaveCount(0);
    await expect(page.getByTestId('legal-version')).toContainText(PRIVACY_VERSION);
    await expect(page.getByTestId('legal-version')).toContainText(PRIVACY_VERSION_DATE);
    await expectHealthy(page);
    expect(errors).toEqual([]);
  });

  test(`em ${path} cada link do índice para no título certo, sem pílula em cima`, async ({
    page,
  }) => {
    await page.goto(path);
    const links = page.getByRole('navigation', { name: 'Índice' }).getByRole('link');
    expect(await links.count()).toBeGreaterThan(5);
    for (const link of await links.all()) {
      const name = (await link.innerText()).trim();
      await link.click();
      const id = new URL(page.url()).hash.slice(1);
      expect(new URL(page.url()).pathname).toBe(path);
      const heading = section(page, id).getByRole('heading', { level: 2 });
      await expect(heading).toHaveText(name);
      await expect(heading).toBeInViewport({ ratio: 1 });
      const isFree = await heading.evaluate((element) => {
        const { left, top, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(left + 8, top + height / 2));
      });
      expect(isFree).toBe(true);
    }
  });

  test(`${path} diz quem responde pelos dados, ou avisa que ainda falta preencher`, async ({
    page,
  }) => {
    await page.goto(path);
    const content = page.getByTestId(testId);
    const emails = content.locator('a[href^="mailto:"]');
    await expect(page.getByTestId('controller-info')).toContainText('Canal de atendimento');
    // O nome e o contato entram no build. Sem eles a página não pode parecer pronta.
    const isPending = (await page.getByTestId('legal-config-warning').count()) > 0;
    if (isPending) {
      await expect(page.getByTestId('legal-config-warning')).toContainText('Não publique assim');
      await expect(content).toContainText(/\[PREENCHER LEGAL_(?:CONTROLLER_NAME|CONTACT_EMAIL)\]/);
    } else {
      await expect(content).not.toContainText('[PREENCHER');
    }
    // Sem e-mail configurado, nenhum link de contato finge funcionar.
    const lacksEmail = (await content.innerText()).includes('[PREENCHER LEGAL_CONTACT_EMAIL]');
    expect((await emails.count()) === 0).toBe(lacksEmail);
  });
}

test('o rodapé de toda página leva à política e aos termos', async ({ page }) => {
  for (const start of ['/', '/mochila', '/privacidade', '/termos', '/rota-que-nao-existe']) {
    for (const { title, path, testId } of PAGES) {
      await (start === '/' ? enter(page) : page.goto(start));
      const link = page
        .getByRole('contentinfo')
        .getByRole('navigation', { name: 'Informações legais' })
        .getByRole('link', { name: title });
      await link.scrollIntoViewIfNeeded();
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await link.click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByTestId(testId)).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
    }
  }
});

test('uma página legal leva à outra, à Mochila e de volta ao site', async ({ page }) => {
  await page.goto('/privacidade');
  const main = page.getByRole('main');
  await main.getByText('Leia também:').getByRole('link', { name: 'Termos de Uso' }).click();
  await expect(page.getByTestId('terms-page')).toBeVisible();
  await main.getByText('Leia também:').getByRole('link').click();
  await expect(page.getByTestId('privacy-page')).toBeVisible();
  await expect(page.getByTestId('bag-pill')).toHaveAttribute('href', '/mochila');
  await page.getByRole('link', { name: 'Voltar ao site' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('o botão voltar devolve o lugar da página, logo depois de um link do índice', async ({
  page,
}) => {
  const scrollY = (): Promise<number> => page.evaluate(() => window.scrollY);
  await page.goto('/privacidade');
  const link = page.getByRole('navigation', { name: 'Índice' }).getByRole('link').nth(3);
  // O índice fica abaixo da dobra: é depois de rolar até ele que o convidado sai do lugar.
  await link.scrollIntoViewIfNeeded();
  const start = await scrollY();
  expect(start).toBeGreaterThan(100);
  await link.click();
  await expect.poll(scrollY).toBeGreaterThan(start + 1000);
  await page.goBack();
  await expect.poll(scrollY).toBeCloseTo(start, 0);
});

test('a política diz quais dados são usados, para quê e com que base legal', async ({ page }) => {
  await page.goto('/privacidade');
  await expectTexts(section(page, 'controlador'), [
    'controlador',
    'Lei nº 13.709/2018',
    'Resolução CD/ANPD nº 2/2022',
    WEDDING_DATE,
  ]);

  const data = section(page, 'dados');
  const row = (name: RegExp): Locator =>
    data.getByRole('row').filter({ has: page.getByRole('rowheader', { name }) });
  await expectTexts(row(/^Nome completo e e-mail/), ['recibo', 'art. 7º, V', 'art. 7º, II']);
  await expectTexts(row(/^CPF/), ['Asaas', 'não é gravado', 'art. 7º, V', 'art. 7º, II']);
  await expectTexts(row(/^Dados do cartão/), ['Só no Asaas', 'não são gravados']);
  await expectTexts(row(/^Apelido e recado/), ['consentimento (art. 7º, I)', 'retirar a qualquer']);
  await expectTexts(row(/^Endereço IP/), [
    'Legítimo interesse',
    'art. 7º, IX',
    'Marco Civil da Internet',
  ]);
  await expectTexts(row(/^Aceite/), ['Versão, data e hora']);
  await expect(data).toContainText('O mural não mostra valores');
});

test('a política nomeia os serviços, a transferência para fora, o prazo e os direitos', async ({
  page,
}) => {
  await page.goto('/privacidade');
  const services = section(page, 'compartilhamento');
  for (const name of [/^Asaas/, /^Resend/, /^Cloudflare/, /^Microsoft Azure/]) {
    await expect(services.getByRole('rowheader', { name })).toBeVisible();
  }
  await expectTexts(services, [
    'Transferência para fora do Brasil',
    'art. 33',
    'Estados Unidos',
    'Não vendemos dados',
  ]);
  await expectTexts(section(page, 'retencao'), [
    `até ${RETENTION_DEADLINE}`,
    'Cópias de segurança',
    'Asaas',
  ]);
  const rights = section(page, 'direitos');
  await expectTexts(rights, [
    /arts?\. 18/,
    'confirmar',
    'receber uma cópia',
    'corrigir',
    'anonimizar',
    'apagar',
    'retirar o consentimento',
    'portabilidade',
  ]);
  await expect(rights.getByRole('link', { name: 'petição à ANPD' })).toHaveAttribute(
    'href',
    /^https:\/\/www\.gov\.br\/anpd\//,
  );
});

test('a política lista tudo que o site grava no navegador, e nada além', async ({
  page,
  context,
}) => {
  await mockCatalog(page);
  await enter(page, '/lojinha');
  await chooseItem(page, 'Sofá da Soneca Lendária');
  await page.getByRole('button', { name: 'Música' }).click();
  await page.getByRole('button', { name: 'Mudo' }).click();
  const kept = await page.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ]);
  expect(kept.length).toBeGreaterThanOrEqual(4);
  expect(await context.cookies()).toEqual([]);

  await page.goto('/privacidade');
  const cookies = section(page, 'cookies');
  await expectTexts(cookies, [
    'não usa cookies de publicidade, de análise de audiência nem de rastreamento',
    'order_token',
  ]);
  for (const key of kept) {
    await expect(cookies.getByRole('rowheader', { name: key })).toBeVisible();
  }
});

test('os termos deixam claro que os presentes são simbólicos, livres e sem entrega', async ({
  page,
}) => {
  await page.goto('/termos');
  await expectTexts(page.getByTestId('symbolic-notice'), [
    'presentes simbólicos em dinheiro',
    'Não há venda nem entrega física de mercadorias',
  ]);
  await expectTexts(section(page, 'natureza'), ['John & Laila', WEDDING_DATE]);
  await expectTexts(section(page, 'pagamento'), [
    'O valor é livre',
    /R\$\s5,00/,
    'mínimo técnico do meio de pagamento',
    'Asaas',
  ]);
  await expectTexts(section(page, 'recados'), [
    'Deixar um recado é opcional',
    /Recado Comum, R\$\s1,00/,
    /Recado Imortal Dourado, R\$\s50,00/,
    /Modo Lendário, R\$\s100,00/,
    'ilícito ou ofensivo',
    'direitos de terceiros',
    RETENTION_DEADLINE,
  ]);
  await expectTexts(section(page, 'estorno'), [
    'pagamento em duplicidade',
    'valor digitado errado',
    'falha do site',
    'Respondemos em até 15 dias',
  ]);
});

test('os preços de recado dos termos são os que o site cobra', async ({ page, request }) => {
  const catalog = (await (await request.get('/api/catalog')).json()) as {
    immortal_tiers: { name: string; price: string }[];
  };
  expect(catalog.immortal_tiers).toHaveLength(3);
  await page.goto('/termos');
  for (const { name, price } of catalog.immortal_tiers) {
    await expect(section(page, 'recados')).toContainText(
      new RegExp(`${name}, R\\$\\s${price.replace('.', ',')}`),
    );
  }
});
