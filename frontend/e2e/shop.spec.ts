import { expect, type Page, test } from '@playwright/test';

import { catalogJson } from '../src/app/testing/fixtures';
import {
  chooseItem,
  confirmPayment,
  enter,
  expectAccessible,
  expectHealthy,
  expectNoSideScroll,
  expectSerious,
  fillPayer,
  openBag,
  pay,
  writeMessage,
} from './support';

interface Item {
  readonly id: string;
  readonly name: string;
  readonly price: string;
}

interface Catalog {
  readonly items: readonly Item[];
  readonly payment: { readonly min_charge: string };
}

async function readCatalog(page: Page): Promise<Catalog> {
  const response = await page.request.get('/api/catalog');
  return (await response.json()) as Catalog;
}

function cheapestOf({ items }: Catalog): Item {
  const [first, ...others] = items;
  if (!first) {
    throw new Error('O catálogo veio vazio.');
  }
  return others.reduce(
    (best, item) => (Number(item.price) < Number(best.price) ? item : best),
    first,
  );
}

/** `"5.00"` da API como a tela escreve: `5,00`. */
function asTyped(amount: string): string {
  return Number(amount).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
}

test('o cartaz promete 21x sem juros e não fala em bandeira', async ({ page }) => {
  await enter(page, '/lojinha');
  const poster = page.getByTestId('installments-poster');
  await poster.scrollIntoViewIfNeeded();
  await expect(
    poster.getByRole('heading', { name: 'PARCELE EM ATÉ 21x SEM JUROS!', exact: true }),
  ).toBeVisible();
  await expect(poster).toContainText('os noivos assumem os juros');
  await expect(poster).toContainText('à vista no Pix');
  const shop = page.locator('app-shop');
  await expect(shop).not.toContainText(/bandeira|visa\b|master|\belo\b|amex|hipercard|12x/i);

  // O cartaz vem antes das prateleiras: é o convite para escolher.
  const posterBox = await poster.boundingBox();
  const aislesBox = await page.getByRole('navigation', { name: 'Seções da lojinha' }).boundingBox();
  expect(posterBox?.y ?? Infinity).toBeLessThan(aislesBox?.y ?? 0);
  await expectNoSideScroll(page);
});

test('os 15 produtos têm preço e desenho próprio em SVG, sem piada proibida', async ({ page }) => {
  const { items } = await readCatalog(page);
  expect(items).toHaveLength(15);
  await enter(page, '/lojinha');
  const cards = page.locator('app-item-card');
  await expect(cards).toHaveCount(items.length);
  const drawings = new Set<string>();
  for (const item of items) {
    const card = cards.filter({ has: page.getByRole('heading', { name: item.name, exact: true }) });
    await expect(card).toContainText(`R$\u00a0${asTyped(item.price)}`);
    // O pacote genérico é um `pm-icon`: aparece quando falta desenho para o produto.
    await expect(card.locator('pm-sprite pm-icon')).toHaveCount(0);
    const paths = card.locator('pm-sprite svg path');
    await expect(paths.first()).toBeAttached();
    drawings.add(
      await paths.evaluateAll((all) => all.map((path) => path.getAttribute('d')).join(' ')),
    );
  }
  expect(drawings.size).toBe(items.length);
  await expect(page.locator('app-shop img')).toHaveCount(0);
  await expect(page.locator('app-shop')).not.toContainText(
    /div[óo]rcio|separação|pensão|ex-(marido|mulher|esposa)|\bavó\b|\bvovó\b/i,
  );
  await expectAccessible(page, 'app-shop');
});

test('a ficha do presente: slider, sugestões e campo andam juntos até a Mochila', async ({
  page,
}) => {
  await enter(page, '/lojinha');
  await page.getByRole('button', { name: 'Quero dar Air Fryer Nível 100' }).click();
  const dialog = page.getByRole('dialog', { name: 'Air Fryer Nível 100' });
  const slider = dialog.getByRole('slider', { name: 'Parte do presente' });
  const amount = dialog.getByLabel('Quanto você quer dar?');
  await expect(slider).toHaveAttribute('aria-valuetext', /R\$\s227,50, 35% do presente\. .+/);
  await expectHealthy(page);
  await slider.press('End');
  await expect(amount).toHaveValue('650,00');
  await dialog.getByRole('button', { name: /Cota Básica/ }).click();
  await expect(slider).toHaveValue('10');
  await expect(amount).toHaveValue('65,00');
  await amount.fill('130');
  await expect(slider).toHaveValue('20');
  await expect(dialog.getByTestId('caption')).not.toBeEmpty();
  await dialog.getByTestId('confirm-item').click();
  await expect(dialog).toBeHidden();

  await expect(page.getByTestId('bag-pill')).toHaveAccessibleName('Mochila, 1 presente');
  await expect(
    page.getByRole('button', { name: 'Mudar valor de Air Fryer Nível 100' }),
  ).toBeVisible();
  await openBag(page);
  await expect(page.getByTestId('bag-line')).toContainText('Um pedaço de 20%');
  await expect(page.getByTestId('total')).toHaveText('R$\u00a0130,00');
});

test('Overkill: a piada secreta aparece e segue até a Mochila', async ({ page }) => {
  await enter(page, '/lojinha');
  await page.getByRole('button', { name: 'Quero dar Ímã de Geladeira Obrigatório' }).click();
  await page.getByLabel('Quanto você quer dar?').fill('30,01');
  await expect(page.getByTestId('caption')).toContainText('outra geladeira só para os ímãs');
  await expect(page.getByRole('slider')).toHaveValue('100');
  await page.getByTestId('confirm-item').click();
  await openBag(page);
  await expect(page.getByTestId('bag-line')).toContainText('Modo Patrão');
});

test('Tô sem dinheiro: da piada ao Pix confirmado, no menor valor que o banco aceita', async ({
  page,
}) => {
  const catalog = await readCatalog(page);
  const cheapest = cheapestOf(catalog);
  const floor = asTyped(catalog.payment.min_charge);
  await enter(page, '/lojinha');
  await page.getByTestId('broke-mode').click();
  const dialog = page.getByRole('dialog', { name: 'MODO SOBREVIVÊNCIA ATIVADO' });
  await expect(dialog).toContainText('Relaxa, guerreiro do fim do mês!');
  await expect(dialog).toContainText('100% honestidade financeira');
  await expect(dialog.getByRole('heading', { name: cheapest.name })).toBeVisible();
  await expect(dialog.getByLabel('Quanto você quer dar?')).toHaveValue(floor);
  await expectHealthy(page);

  // Um clique: sem passar pela ficha do presente, já cai na Mochila.
  await dialog.getByTestId('broke-confirm').click();
  await expect(page).toHaveURL(/\/mochila$/);
  await expect(page.getByTestId('bag-line')).toHaveCount(1);
  await expect(page.getByTestId('bag-line')).toContainText(cheapest.name);
  await expect(page.getByTestId('total')).toHaveText(`R$\u00a0${floor}`);

  await fillPayer(page);
  const body = await pay(page);
  expect(body.lines).toEqual([{ item_id: cheapest.id, amount: catalog.payment.min_charge }]);
  expect(body.payment).toEqual({ method: 'pix' });
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  await expectSerious(page.getByTestId('order-pending'));
  await confirmPayment(page);
  await expect(page.locator('app-level-up')).toContainText(cheapest.name);
  await expect(page.locator('app-level-up')).toContainText(`R$\u00a0${floor}`);
});

test('Tô sem dinheiro: o valor é editável, para cima, e o piso não deixa descer', async ({
  page,
}) => {
  const catalog = await readCatalog(page);
  const cheapest = cheapestOf(catalog);
  await enter(page, '/lojinha');
  await page.getByTestId('broke-mode').click();
  const dialog = page.getByRole('dialog', { name: 'MODO SOBREVIVÊNCIA ATIVADO' });
  const amount = dialog.getByLabel('Quanto você quer dar?');
  await amount.fill('1');
  await dialog.getByTestId('broke-confirm').click();
  await expect(dialog).toContainText(
    `O banco não aceita menos que R$\u00a0${asTyped(catalog.payment.min_charge)}`,
  );
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByTestId('bag-pill')).toHaveAccessibleName('Mochila, vazia');

  await amount.fill('12,50');
  await expect(dialog).toContainText('Opa, sobrou um troco!');
  await dialog.getByTestId('broke-confirm').click();
  await expect(page).toHaveURL(/\/mochila$/);
  await writeMessage(page, 'common', 'Foi o que deu, com muito carinho.');
  await expect(page.getByTestId('total')).toHaveText('R$\u00a013,50');
  await fillPayer(page);
  const body = await pay(page);
  expect(body.lines).toEqual([{ item_id: cheapest.id, amount: '12.50' }]);
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
});

test('Tô sem dinheiro segue a API: outro piso e outro item mais barato mudam a oferta', async ({
  page,
}) => {
  await page.route('**/api/catalog', (route) =>
    route.fulfill({
      json: { ...catalogJson, payment: { ...catalogJson.payment, min_charge: '7.30' } },
    }),
  );
  await enter(page, '/lojinha');
  await page.getByTestId('broke-mode').click();
  const dialog = page.getByRole('dialog', { name: 'MODO SOBREVIVÊNCIA ATIVADO' });
  await expect(
    dialog.getByRole('heading', { name: 'Kit Emergência Queimei o Jantar' }),
  ).toBeVisible();
  await expect(dialog.getByLabel('Quanto você quer dar?')).toHaveValue('7,30');
  await dialog.getByRole('button', { name: 'Agora não' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('bag-pill')).toHaveAccessibleName('Mochila, vazia');
});

test('Tô sem dinheiro com o presente já na Mochila: avisa e atualiza, sem duplicar', async ({
  page,
}) => {
  const cheapest = cheapestOf(await readCatalog(page));
  await enter(page, '/lojinha');
  await chooseItem(page, cheapest.name, '20');
  await page.getByTestId('broke-mode').click();
  const dialog = page.getByRole('dialog', { name: 'MODO SOBREVIVÊNCIA ATIVADO' });
  await expect(dialog).toContainText('já está na sua Mochila com R$\u00a020,00');
  await dialog.getByRole('button', { name: 'Atualizar e continuar' }).click();
  await expect(page.getByTestId('bag-line')).toHaveCount(1);
  await expect(page.getByTestId('total')).toHaveText('R$\u00a05,00');
});
