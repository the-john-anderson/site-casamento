import { cents } from '../../core/money/money';
import { type CardBrand } from './br-documents';
import { installmentOptions } from './installments';

const rules = {
  min_installment: cents(500),
  max_installments: 21,
  max_installments_other_brands: 12,
};
const counts = (total: number, brand: CardBrand | null): number =>
  installmentOptions(cents(total), rules, brand).length;

const OTHERS: readonly CardBrand[] = [
  'elo',
  'amex',
  'hipercard',
  'diners',
  'discover',
  'jcb',
  'other',
];

describe('installmentOptions', () => {
  it.each([
    [499, 1],
    [5999, 11],
    [6500, 13],
    [10_499, 20],
    [10_500, 21],
    [1_000_000, 21],
  ])('Visa, Mastercard ou bandeira a descobrir, total de %i centavos: até %ix', (total, most) => {
    expect(counts(total, 'visa')).toBe(most);
    expect(counts(total, 'mastercard')).toBe(most);
    expect(counts(total, null)).toBe(most);
  });

  it.each([
    [499, 1],
    [999, 1],
    [1000, 2],
    [1499, 2],
    [5999, 11],
    [6000, 12],
    [1_000_000, 12],
  ])('demais bandeiras, total de %i centavos: até %ix', (total, most) => {
    for (const brand of OTHERS) {
      expect(counts(total, brand)).toBe(most);
    }
  });

  it('o limite das demais bandeiras nunca passa do máximo geral', () => {
    const lower = { ...rules, max_installments: 6 };
    expect(installmentOptions(cents(100_000), lower, 'elo')).toHaveLength(6);
  });

  it('mostra o valor da parcela e marca a divisão que não é exata', () => {
    const [cash, two, three] = installmentOptions(cents(10_000), rules, null);
    expect(cash).toEqual({ count: 1, label: 'À vista, R$\u00a0100,00', uneven: false });
    expect(two).toEqual({ count: 2, label: '2x de R$\u00a050,00 sem juros', uneven: false });
    expect(three).toEqual({ count: 3, label: '3x de R$\u00a033,33 sem juros', uneven: true });
  });

  it('nenhuma opção fala de bandeira ou de restrição', () => {
    for (const brand of [null, 'visa', ...OTHERS] as const) {
      const labels = installmentOptions(cents(100_001), rules, brand).map(({ label }) => label);
      expect(labels.join(' ')).not.toMatch(/visa|master|elo|amex|bandeira|só|somente|apenas/i);
    }
  });

  it('sem piso, vale o máximo do gateway', () => {
    expect(
      installmentOptions(
        cents(100),
        { min_installment: cents(0), max_installments: 3, max_installments_other_brands: 3 },
        null,
      ),
    ).toHaveLength(3);
  });
});
