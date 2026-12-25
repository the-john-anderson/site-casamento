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

/** Grupos de quatro, ou 4-6-5 no Amex, até o tamanho da bandeira. */
export function maskCardNumber(text: string): string {
  const brand = cardBrand(text);
  const digits = digitsOf(text).slice(0, Math.max(...cardLengths(brand)));
  return brand === 'amex'
    ? digits.replace(/^(\d{4})(\d)/, '$1 $2').replace(/^(\d{4} \d{6})(\d)/, '$1 $2')
    : digits.replace(/(\d{4})(?=\d)/g, '$1 ');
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

export function maskCvv(text: string, brand: CardBrand | null = null): string {
  return digitsOf(text).slice(0, Math.max(...cvvLengths(brand)));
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

/** Dígito de Luhn e um tamanho que a bandeira usa. */
export function isValidCardNumber(text: string): boolean {
  const digits = digitsOf(text);
  return passesLuhn(digits) && cardLengths(cardBrand(digits)).includes(digits.length);
}

function passesLuhn(digits: string): boolean {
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

/** `other`: número completo e válido que não é de nenhuma das bandeiras conhecidas. */
export type CardBrand =
  'visa' | 'mastercard' | 'elo' | 'amex' | 'hipercard' | 'diners' | 'discover' | 'jcb' | 'other';

type KnownBrand = Exclude<CardBrand, 'other'>;

export const BRAND_NAMES: Readonly<Record<KnownBrand, string>> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  elo: 'Elo',
  amex: 'Amex',
  hipercard: 'Hipercard',
  diners: 'Diners',
  discover: 'Discover',
  jcb: 'JCB',
};

/**
 * Prefixos de cada bandeira, como `de-até` ou um valor só. A ordem decide quem fica com um prefixo
 * em comum: Elo e Hipercard são recortes de faixas de outras. Os da Elo que começam com 4 são os
 * mesmos de `_VISA_RE`, no backend.
 */
const PREFIXES: readonly (readonly [KnownBrand, string])[] = [
  [
    'elo',
    `401178-401179 431274 438935 451416 457393 457631-457632 504175 506699-506778 509000-509999
    627780 636297 636368 650031-650033 650035-650051 650405-650439 650485-650538 650541-650598
    650700-650718 650720-650727 650901-650978 651652-651679 655000-655019 655021-655058`,
  ],
  ['hipercard', '606282 384100 384140 384160'],
  ['mastercard', '51-55 2221-2720'],
  ['amex', '34 37'],
  ['diners', '300-305 36 38-39'],
  ['jcb', '2131 1800 3528-3589'],
  ['discover', '6011 644-649 65'],
  ['visa', '4'],
];
const BRAND_RANGES = PREFIXES.map(([brand, list]) => ({
  brand,
  ranges: list.split(/\s+/).map((range) => {
    const [from = '', to = from] = range.split('-');
    return { from, to };
  }),
}));

/** Pelos primeiros dígitos, enquanto se digita. `null` até dar para saber. */
export function cardBrand(text: string): CardBrand | null {
  const digits = digitsOf(text);
  if (digits === '') {
    return null;
  }
  for (const { brand, ranges } of BRAND_RANGES) {
    const matches = ranges.map(({ from, to }) => matchPrefix(digits, from, to));
    if (matches.includes('certain')) {
      return brand;
    }
    // O 4 já vale como Visa: esperar o sexto dígito só para descartar a Elo atrasaria quase todos.
    if (matches.includes('possible') && !digits.startsWith('4')) {
      return null;
    }
  }
  return passesLuhn(digits) ? 'other' : null;
}

function matchPrefix(digits: string, from: string, to: string): 'certain' | 'possible' | 'no' {
  const lowest = digits.slice(0, from.length).padEnd(from.length, '0');
  const highest = digits.slice(0, from.length).padEnd(from.length, '9');
  if (lowest >= from && highest <= to) {
    return 'certain';
  }
  return highest >= from && lowest <= to ? 'possible' : 'no';
}

const ANY_LENGTH: readonly number[] = [13, 14, 15, 16, 17, 18, 19];

/** Visa e Mastercard só nos tamanhos que o servidor reconhece como delas. */
function cardLengths(brand: CardBrand | null): readonly number[] {
  switch (brand) {
    case 'visa':
      return [13, 16, 19];
    case 'mastercard':
    case 'elo':
      return [16];
    case 'amex':
      return [15];
    case 'hipercard':
    case 'diners':
    case 'discover':
    case 'jcb':
    case 'other':
    case null:
      return ANY_LENGTH;
  }
}

/** Quantos números tem o código de segurança. Sem bandeira, vale o que o servidor aceita. */
export function cvvLengths(brand: CardBrand | null): readonly number[] {
  if (brand === null || brand === 'other') {
    return [3, 4];
  }
  return brand === 'amex' ? [4] : [3];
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
