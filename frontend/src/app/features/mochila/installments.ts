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
  /** Acima do limite comum: só Visa e Mastercard. */
  readonly extended: boolean;
}

/**
 * Parcelas sem juros que respeitam o piso do gateway. À vista está sempre na lista. Sem bandeira
 * reconhecida (`null`), as que dependem dela entram marcadas como `extended`.
 */
export function installmentOptions(
  total: Cents,
  rules: InstallmentRules,
  brand: CardBrand | null,
): readonly InstallmentOption[] {
  const common = Math.min(rules.max_installments, rules.max_installments_other_brands);
  const byBrand = brand === 'other' ? common : rules.max_installments;
  const byFloor = rules.min_installment > 0 ? Math.floor(total / rules.min_installment) : byBrand;
  const most = Math.max(1, Math.min(byBrand, byFloor));
  return Array.from({ length: most }, (_, index) => ({
    count: index + 1,
    label: labelFor(total, index + 1),
    extended: index + 1 > common,
  }));
}

/** Explica por que a parcela escolhida deu lugar à maior que ainda vale. */
export function loweredNotice(from: number, to: number, reason: 'brand' | 'total'): string {
  const now = to === 1 ? 'pagamento à vista' : `${to}x`;
  return reason === 'brand'
    ? `Acima de ${to}x, só Visa e Mastercard. Trocamos ${from}x por ${now}.`
    : `O total mudou e não cabe mais em ${from}x. Trocamos por ${now}.`;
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
