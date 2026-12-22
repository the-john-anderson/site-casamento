import { cents } from '../../core/money/money';
import { installmentOptions } from './installments';

const rules = { min_installment: cents(500), max_installments: 12 };
const counts = (total: number): number => installmentOptions(cents(total), rules).length;

describe('installmentOptions', () => {
  it.each([
    [499, 1],
    [999, 1],
    [1000, 2],
    [1499, 2],
    [5999, 11],
    [6000, 12],
    [1_000_000, 12],
  ])('total de %i centavos: até %ix', (total, most) => {
    expect(counts(total)).toBe(most);
  });

  it('mostra a parcela e avisa quando sobram centavos', () => {
    const [cash, two, three] = installmentOptions(cents(10_000), rules);
    expect(cash?.label).toBe('À vista, R$\u00a0100,00');
    expect(two?.label).toBe('2x de R$\u00a050,00 sem juros');
    expect(three?.label).toBe('3x de R$\u00a033,33 sem juros (e uns centavos)');
  });

  it('sem piso, vale o máximo do gateway', () => {
    expect(
      installmentOptions(cents(100), { min_installment: cents(0), max_installments: 3 }),
    ).toHaveLength(3);
  });
});
