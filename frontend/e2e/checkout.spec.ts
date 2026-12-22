import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** CPF e cartões de teste públicos, com dígitos verificadores válidos. */
const CPF = '52998224725';
const APPROVED_CARD = '4111111111111111';
const DECLINED_CARD = '4000000000000002';

async function expectHealthy(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => ({ id, nodes: nodes.map((n) => n.html) }))).toEqual([]);
}

async function chooseItem(page: Page, name: string, amount?: string): Promise<void> {
  await page.getByRole('button', { name: `Quero dar ${name}` }).click();
  if (amount !== undefined) {
    await page.getByLabel('Quanto você quer dar?').fill(amount);
  }
  await page.getByTestId('confirm-item').click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

async function openBag(page: Page): Promise<void> {
  await page.getByRole('link', { name: /^Mochila/ }).click();
  await expect(page.getByRole('heading', { name: 'Sua Mochila' })).toBeVisible();
}

async function fillPeople(page: Page, nickname: string): Promise<void> {
  await page.getByLabel('Seu nome ou apelido').fill(nickname);
  await page.getByLabel('Nome completo de quem paga').fill('Maria de Teste');
  await page.getByLabel('CPF').pressSequentially(CPF);
  await expect(page.getByLabel('CPF')).toHaveValue('529.982.247-25');
  await page.getByLabel('E-mail').fill('maria@example.com');
}

async function fillCard(page: Page, number: string): Promise<void> {
  await page.getByLabel('Número do cartão').pressSequentially(number);
  await page.getByLabel('Nome impresso no cartão').fill('MARIA DE TESTE');
  await page.getByLabel('Validade').pressSequentially('1240');
  await page.getByLabel('CVV').fill('123');
  await page.getByLabel('CEP da fatura').pressSequentially('01310100');
  await page.getByRole('textbox', { name: 'Número', exact: true }).fill('100');
  await page.getByLabel('Telefone com DDD').pressSequentially('11999998888');
}

async function confirmPayment(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/pedido\/[\da-f-]{36}$/);
  await page.getByRole('button', { name: 'Simular pagamento' }).click();
  await expect(page.getByRole('heading', { name: /Level Up/ })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/lojinha');
});

test('Pix do começo ao fim: slider, Mochila, QR Code, recarregar e Level Up', async ({ page }) => {
  await page.getByRole('button', { name: 'Quero dar Air Fryer Nível 100' }).click();
  const slider = page.getByRole('slider', { name: 'Parte do presente' });
  await expect(slider).toHaveAttribute('aria-valuetext', /R\$\s227,50, 35% do presente\. .+/);
  await expectHealthy(page);
  await slider.press('End');
  await expect(page.getByLabel('Quanto você quer dar?')).toHaveValue('650,00');
  await page.getByRole('button', { name: /Cota Básica/ }).click();
  await expect(slider).toHaveValue('10');
  await page.getByTestId('confirm-item').click();

  await openBag(page);
  await expect(page.getByTestId('bag-line')).toHaveCount(1);
  await page.getByRole('button', { name: 'Hoje não' }).click();
  await expect(page.getByTestId('upsell')).toBeHidden();

  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toBeFocused();
  await expectHealthy(page);

  await fillPeople(page, 'Tia do Pavê');
  await page.getByTestId('pay').click();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  await expect(page.getByTestId('pix-code')).not.toHaveValue('');
  await expectHealthy(page);

  await page.reload();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mochila, 1 presente' })).toBeVisible();
  await confirmPayment(page);
  await expect(page.getByRole('link', { name: 'Mochila, vazia' })).toBeVisible();
});

test('cartão aprovado em 3 vezes', async ({ page }) => {
  await chooseItem(page, 'Teclado Mecânico do Divórcio', '300');
  await openBag(page);
  await fillPeople(page, 'Primo do Churrasco');
  await page.getByText('Cartão de crédito').click();
  await fillCard(page, APPROVED_CARD);
  await page.getByLabel('Parcelas').selectOption('3');
  await expect(page.getByLabel('Parcelas')).toContainText('3x de R$\u00a0100,00 sem juros');
  await expectHealthy(page);
  await page.getByTestId('pay').click();
  await confirmPayment(page);
});

test('cartão recusado: nada se perde e dá para trocar por Pix', async ({ page }) => {
  await chooseItem(page, 'Jantar Chique com Porção Minúscula', '50');
  await openBag(page);
  await fillPeople(page, 'Tio do Zap');
  await page.getByText('Cartão de crédito').click();
  await fillCard(page, DECLINED_CARD);
  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toContainText('Nada foi cobrado');
  await expect(page.getByTestId('problems')).toBeFocused();
  await expect(page.getByTestId('problems')).toBeInViewport();
  await expect(page.getByLabel('Número do cartão')).toHaveValue('');
  await expect(page.getByTestId('bag-line')).toHaveCount(1);
  await page.getByRole('button', { name: 'Trocar para Pix' }).click();
  await page.getByTestId('pay').click();
  await expect(page.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
});

test('Overkill: a piada secreta aparece e segue até a Mochila', async ({ page }) => {
  await page.getByRole('button', { name: 'Quero dar Ímã de Geladeira Obrigatório' }).click();
  await page.getByLabel('Quanto você quer dar?').fill('30,01');
  await expect(page.getByTestId('caption')).toContainText('outra geladeira só para os ímãs');
  await expect(page.getByRole('slider')).toHaveValue('100');
  await page.getByTestId('confirm-item').click();
  await openBag(page);
  await expect(page.getByTestId('bag-line')).toContainText('Modo Patrão');
});

test('recado imortal pago aparece no Hall da Fama, sem valores', async ({ page }) => {
  const nickname = `Lenda ${Date.now().toString(36)}`;
  await chooseItem(page, 'Kit Emergência Queimei o Jantar', '40');
  await openBag(page);
  await fillPeople(page, nickname);
  await page.getByRole('radio', { name: /Recado Imortal Dourado/ }).check({ force: true });
  await page.getByTestId('pay').click();
  await expect(page.getByTestId('problems')).toContainText('primeiro escreva o recado');
  await page.getByLabel(/Recado para John & Laila/).fill('Que nunca falte pizza nesta casa.');
  await expect(page.getByTestId('total')).toHaveText('R$\u00a090,00');
  await page.getByTestId('pay').click();
  await confirmPayment(page);
  await page.getByRole('link', { name: 'Ver o mural' }).click();
  const entry = page.getByTestId('hall').getByRole('listitem').filter({ hasText: nickname });
  await expect(entry.first()).toContainText('Que nunca falte pizza nesta casa.');
  await expect(entry.first()).not.toContainText(/R\$|%/);
});
