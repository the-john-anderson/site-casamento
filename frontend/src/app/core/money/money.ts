/**
 * Dinheiro no frontend: sempre centavos inteiros, nunca reais em ponto flutuante.
 * O maior valor do contrato (9999999.99) vezes 100% cabe com folga em `Number.MAX_SAFE_INTEGER`.
 */
declare const centsBrand: unique symbol;
export type Cents = number & { readonly [centsBrand]: true };

const API_MONEY = /^\d{1,7}\.\d{2}$/;
const MAX_CENTS = 999_999_999;

export const MIN_AMOUNT = 1 as Cents;
export const ZERO = 0 as Cents;

export function isCents(value: unknown): value is Cents {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_CENTS;
}

export function cents(value: number): Cents {
  if (!isCents(value)) {
    throw new RangeError('Valor em centavos inválido.');
  }
  return value;
}

/** `"50.00"` do contrato para 5000. Devolve `null` se não seguir o formato. */
export function parseApiMoney(text: string): Cents | null {
  return API_MONEY.test(text) ? cents(Number(text.replace('.', ''))) : null;
}

/** 5000 para `"50.00"`, o formato do contrato. */
export function toApiMoney(amount: Cents): string {
  const { reais, centavos } = split(amount);
  return `${reais}.${centavos}`;
}

/** 123456 para `"R$ 1.234,56"`, com espaço inseparável. */
export function formatBrl(amount: Cents): string {
  return `R$\u00a0${formatBrlNumber(amount)}`;
}

/** 123456 para `"1.234,56"`, para campos digitáveis que já mostram o prefixo R$. */
export function formatBrlNumber(amount: Cents): string {
  const { reais, centavos } = split(amount);
  return `${reais.replace(/\B(?=(\d{3})+$)/g, '.')},${centavos}`;
}

/**
 * Lê o que o convidado digitou: `50`, `50,5`, `1.234,56`, `R$ 50`.
 * Ponto seguido de 1 ou 2 dígitos no fim vale como vírgula (teclados de celular);
 * ponto seguido de 3 dígitos é milhar. Devolve `null` se for ambíguo, inválido ou grande demais.
 */
export function parseBrlInput(text: string): Cents | null {
  const clean = text.replace(/[\s\u00a0]|R\$/gi, '');
  const match =
    /^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{0,2}))?$/.exec(clean) ?? /^(\d+)\.(\d{1,2})$/.exec(clean);
  if (!match) {
    return null;
  }
  const reais = (match[1] ?? '').replaceAll('.', '');
  const centavos = (match[2] ?? '').padEnd(2, '0');
  const value = Number(reais + centavos);
  return isCents(value) ? value : null;
}

export function sumCents(amounts: Iterable<Cents>): Cents {
  let total = 0;
  for (const amount of amounts) {
    total += amount;
  }
  return cents(total);
}

/**
 * Valor de `percent`% do preço, arredondado half-up para o centavo e nunca abaixo de 1 centavo.
 * `percent` é inteiro e pode passar de 100 (Overkill).
 */
export function amountFromPercent(price: Cents, percent: number): Cents {
  if (!Number.isInteger(percent) || percent < 0) {
    throw new RangeError('Percentual inválido.');
  }
  return cents(Math.max(MIN_AMOUNT, divideFloor(price * percent + 50, 100)));
}

/**
 * Maior percentual inteiro cujo valor não passa de `amount`, no mínimo 1.
 * Assim `percentFromAmount(p, amountFromPercent(p, x)) === x` para preços a partir de R$ 1,00,
 * e 100% só aparece quando o presente foi mesmo pago inteiro.
 */
export function percentFromAmount(price: Cents, amount: Cents): number {
  return price === 0 ? 1 : Math.max(1, divideFloor(amount * 100 + 49, price));
}

/** Overkill compara valores, não percentuais: 1 centavo acima do preço já conta. */
export function isOverkill(price: Cents, amount: Cents): boolean {
  return amount > price;
}

function split(amount: Cents): { reais: string; centavos: string } {
  const digits = String(amount).padStart(3, '0');
  return { reais: digits.slice(0, -2), centavos: digits.slice(-2) };
}

/** Divisão inteira exata: tira o resto antes de dividir. */
function divideFloor(dividend: number, divisor: number): number {
  return (dividend - (dividend % divisor)) / divisor;
}
