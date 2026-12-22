/** Máscaras e dígitos verificadores dos dados fiscais. Espelha `backend/app/domain/documents.py`. */

export function digitsOf(text: string): string {
  return text.replace(/\D/g, '');
}

export function maskCpf(text: string): string {
  return digitsOf(text)
    .slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2');
}

export function maskCardNumber(text: string): string {
  const digits = digitsOf(text).slice(0, 19);
  if (/^3[47]/.test(digits)) {
    return digits
      .slice(0, 15)
      .replace(/^(\d{4})(\d)/, '$1 $2')
      .replace(/^(\d{4} \d{6})(\d)/, '$1 $2');
  }
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

/** Aceita `5`, `05/30` e o `05/2030` que alguns navegadores preenchem sozinhos. */
export function maskExpiry(text: string): string {
  let digits = digitsOf(text);
  if (/^[2-9]/.test(digits)) {
    digits = `0${digits}`;
  }
  if (/^\d{2}20\d{2}$/.test(digits)) {
    digits = digits.slice(0, 2) + digits.slice(4);
  }
  return digits.slice(0, 4).replace(/^(\d{2})(\d)/, '$1/$2');
}

export function maskCvv(text: string): string {
  return digitsOf(text).slice(0, 4);
}

export function maskPostalCode(text: string): string {
  return digitsOf(text)
    .slice(0, 8)
    .replace(/^(\d{5})(\d)/, '$1-$2');
}

export function maskPhone(text: string): string {
  let digits = digitsOf(text);
  if (digits.length > 11 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  digits = digits.slice(0, 11);
  if (digits.length <= 2) {
    return digits;
  }
  const prefixEnd = digits.length === 11 ? 7 : 6;
  const suffix = digits.slice(prefixEnd);
  return `(${digits.slice(0, 2)}) ${digits.slice(2, prefixEnd)}${suffix && `-${suffix}`}`;
}

export function isValidCpf(text: string): boolean {
  const digits = digitsOf(text);
  if (digits.length !== 11 || /^(\d)\1+$/.test(digits)) {
    return false;
  }
  const first = cpfCheckDigit(digits.slice(0, 9));
  return digits.slice(9) === first + cpfCheckDigit(digits.slice(0, 9) + first);
}

function cpfCheckDigit(digits: string): string {
  const sum = Array.from(digits).reduce(
    (total, digit, index) => total + Number(digit) * (digits.length + 1 - index),
    0,
  );
  return String(((sum * 10) % 11) % 10);
}

/** 13 a 19 dígitos com Luhn. */
export function isValidCardNumber(text: string): boolean {
  const digits = digitsOf(text);
  if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits)) {
    return false;
  }
  const sum = Array.from(digits)
    .reverse()
    .reduce((total, digit, index) => {
      const value = Number(digit) * (1 + (index % 2));
      return total + (value > 9 ? value - 9 : value);
    }, 0);
  return sum % 10 === 0;
}

export type CardBrand = 'visa' | 'mastercard' | 'other';

/** Prefixos da Elo com cara de Visa. */
const ELO_LIKE_VISA = /^(?:40117[89]|431274|438935|451416|457393|45763[12])/;

/** Pelos primeiros dígitos, enquanto se digita. `null` até dar para saber. */
export function cardBrand(text: string): CardBrand | null {
  const digits = digitsOf(text);
  if (digits.startsWith('4')) {
    return ELO_LIKE_VISA.test(digits) ? 'other' : 'visa';
  }
  // 51 a 55 e 2221 a 2720.
  if (/^(?:5[1-5]|2(?:22[1-9]|2[3-9]|[3-6]|7[01]|720))/.test(digits)) {
    return 'mastercard';
  }
  return /^(?:5|2|22|222|27|272)?$/.test(digits) ? null : 'other';
}

export interface CardExpiry {
  readonly month: string;
  readonly year: string;
}

export function parseExpiry(text: string): CardExpiry | null {
  const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(text);
  return match ? { month: match[1] ?? '', year: `20${match[2] ?? ''}` } : null;
}

/** O cartão vale até o fim do mês impresso. */
export function isExpired({ month, year }: CardExpiry, now: Date): boolean {
  return Number(year) * 12 + Number(month) - 1 < now.getUTCFullYear() * 12 + now.getUTCMonth();
}

/** DDD sem zero e, com 9 dígitos, celular começando por 9. */
export function isValidPhone(text: string): boolean {
  return /^[1-9]{2}(?:9\d{8}|[2-9]\d{7})$/.test(digitsOf(text));
}
