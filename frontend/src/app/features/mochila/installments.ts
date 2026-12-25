import { type Catalog } from '../../core/api/models';
import { cents, type Cents, formatBrl } from '../../core/money/money';
import { type CardBrand } from './br-documents';

type InstallmentRules = Pick<
  Catalog['payment'],
  'min_installment' | 'max_installments' | 'max_installments_other_brands'
>;

export interface InstallmentOption {
  readonly count: number;
  readonly label: string;
  /** A divisão não é exata: uma das parcelas leva os centavos que sobram. */
  readonly uneven: boolean;
}

/**
 * Parcelas sem juros que respeitam o piso do gateway e o que a bandeira aceita. À vista está
 * sempre na lista. Enquanto não dá para saber a bandeira (`null`), vale o máximo geral.
 */
export function installmentOptions(
  total: Cents,
  rules: InstallmentRules,
  brand: CardBrand | null,
): readonly InstallmentOption[] {
  const byBrand = maxByBrand(rules, brand);
  const byFloor = rules.min_installment > 0 ? Math.floor(total / rules.min_installment) : byBrand;
  const most = Math.max(1, Math.min(byBrand, byFloor));
  return Array.from({ length: most }, (_, index) => optionFor(total, index + 1));
}

function maxByBrand(rules: InstallmentRules, brand: CardBrand | null): number {
  return brand === null || brand === 'visa' || brand === 'mastercard'
    ? rules.max_installments
    : Math.min(rules.max_installments, rules.max_installments_other_brands);
}

function optionFor(total: Cents, count: number): InstallmentOption {
  if (count === 1) {
    return { count, label: `À vista, ${formatBrl(total)}`, uneven: false };
  }
  const rest = total % count;
  const each = formatBrl(cents((total - rest) / count));
  return { count, label: `${count}x de ${each} sem juros`, uneven: rest !== 0 };
}
