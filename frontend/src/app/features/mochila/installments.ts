import { type Catalog } from '../../core/api/models';
import { cents, type Cents, formatBrl } from '../../core/money/money';

type InstallmentRules = Pick<Catalog['payment'], 'min_installment' | 'max_installments'>;

export interface InstallmentOption {
  readonly count: number;
  readonly label: string;
}

/** Parcelas sem juros que respeitam o piso do gateway. À vista está sempre na lista. */
export function installmentOptions(
  total: Cents,
  rules: InstallmentRules,
): readonly InstallmentOption[] {
  const byFloor =
    rules.min_installment > 0 ? Math.floor(total / rules.min_installment) : rules.max_installments;
  const most = Math.max(1, Math.min(rules.max_installments, byFloor));
  return Array.from({ length: most }, (_, index) => ({
    count: index + 1,
    label: labelFor(total, index + 1),
  }));
}

function labelFor(total: Cents, count: number): string {
  if (count === 1) {
    return `À vista, ${formatBrl(total)}`;
  }
  const rest = total % count;
  const each = formatBrl(cents((total - rest) / count));
  // O gateway joga os centavos que sobram em uma das parcelas.
  return `${count}x de ${each} sem juros${rest === 0 ? '' : ' (e uns centavos)'}`;
}
