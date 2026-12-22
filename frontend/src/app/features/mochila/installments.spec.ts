import { cents } from '../../core/money/money';
import { type CardBrand } from './br-documents';
import { installmentOptions, loweredNotice } from './installments';

const rules = {
  min_installment: cents(500),
  max_installments: 21,
  max_installments_other_brands: 12,
};
const counts = (total: number, brand: CardBrand | null): number =>
  installmentOptions(cents(total), rules, brand).length;

describe('installmentOptions', () => {
  it.each([
    [499, 1],
    [999, 1],
    [1000, 2],
    [1499, 2],
    [5999, 11],
    [6000, 12],
    [1_000_000, 12],
  ])('outra bandeira, total de %i centavos: até %ix', (total, most) => {
    expect(counts(total, 'other')).toBe(most);
  });

  it.each([
    [499, 1],
    [5999, 11],
    [6500, 13],
    [10_499, 20],
    [10_500, 21],
    [1_000_000, 21],
  ])('Visa, Mastercard ou sem número, total de %i centavos: até %ix', (total, most) => {
    expect(counts(total, 'visa')).toBe(most);
    expect(counts(total, 'mastercard')).toBe(most);
    expect(counts(total, null)).toBe(most);
  });

  it('marca só as parcelas acima do limite comum', () => {
    const extended = installmentOptions(cents(100_000), rules, null).filter(
      (option) => option.extended,
    );
    expect(extended.map(({ count }) => count)).toEqual([13, 14, 15, 16, 17, 18, 19, 20, 21]);
  });

  it('o limite das outras bandeiras nunca passa do máximo geral', () => {
    const lower = { ...rules, max_installments: 6 };
    const options = installmentOptions(cents(100_000), lower, 'other');
    expect(options).toHaveLength(6);
    expect(options.some(({ extended }) => extended)).toBe(false);
  });

  it('mostra a parcela e avisa quando sobram centavos', () => {
    const [cash, two, three] = installmentOptions(cents(10_000), rules, null);
    expect(cash?.label).toBe('À vista, R$\u00a0100,00');
    expect(two?.label).toBe('2x de R$\u00a050,00 sem juros');
    expect(three?.label).toBe('3x de R$\u00a033,33 sem juros (e uns centavos)');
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

describe('loweredNotice', () => {
  it('diz o motivo e o que ficou no lugar', () => {
    expect(loweredNotice(18, 12, 'brand')).toBe(
      'Acima de 12x, só Visa e Mastercard. Trocamos 18x por 12x.',
    );
    expect(loweredNotice(6, 1, 'total')).toBe(
      'O total mudou e não cabe mais em 6x. Trocamos por pagamento à vista.',
    );
  });
});
