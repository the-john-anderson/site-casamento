import {
  type CardBrand,
  cardBrand,
  cvvLengths,
  isExpired,
  isValidCardNumber,
  isValidCpf,
  isValidPhone,
  maskCardNumber,
  maskCpf,
  maskCvv,
  maskExpiry,
  maskPhone,
  maskPostalCode,
  parseExpiry,
} from './br-documents';

describe('máscaras', () => {
  it.each([
    [maskCpf, '52998224725', '529.982.247-25'],
    [maskCpf, '5299', '529.9'],
    [maskCpf, '529.982.247-259', '529.982.247-25'],
    [maskCardNumber, '4111111111111111', '4111 1111 1111 1111'],
    [maskCardNumber, '378282246310005', '3782 822463 10005'],
    [maskCardNumber, '3714496353984319999', '3714 496353 98431'],
    [maskCardNumber, '37828', '3782 8'],
    [maskCardNumber, '41111', '4111 1'],
    [maskCardNumber, '4111111111111111000', '4111 1111 1111 1111 000'],
    [maskCardNumber, '55555555555544441', '5555 5555 5555 4444'],
    [maskExpiry, '5', '05'],
    [maskExpiry, '1', '1'],
    [maskExpiry, '0530', '05/30'],
    [maskExpiry, '05/2030', '05/30'],
    [maskCvv, '12a345', '1234'],
    [maskPostalCode, '01310100', '01310-100'],
    [maskPhone, '11', '11'],
    [maskPhone, '1133334444', '(11) 3333-4444'],
    [maskPhone, '11999998888', '(11) 99999-8888'],
    [maskPhone, '+55 11 99999-8888', '(11) 99999-8888'],
  ])('%o de %s: %s', (mask, input, expected) => {
    expect(mask(input)).toBe(expected);
    expect(mask(expected)).toBe(expected);
  });
});

/** Completa o prefixo com zeros e o dígito que fecha o Luhn. */
function cardNumber(prefix: string, length: number): string {
  const body = prefix.padEnd(length - 1, '0');
  const sum = Array.from(body)
    .reverse()
    .reduce((total, digit, index) => {
      const value = Number(digit) * (index % 2 === 0 ? 2 : 1);
      return total + (value > 9 ? value - 9 : value);
    }, 0);
  return body + String((10 - (sum % 10)) % 10);
}

describe('bandeira do cartão', () => {
  it.each<readonly [string, CardBrand | null]>([
    ['', null],
    ['4', 'visa'],
    ['4111 1111 1111 1111', 'visa'],
    ['4011 77', 'visa'],
    ['4011 78', 'elo'],
    ['4011 79', 'elo'],
    ['4011 80', 'visa'],
    ['4312 74', 'elo'],
    ['4389 35', 'elo'],
    ['4514 16', 'elo'],
    ['4573 93', 'elo'],
    ['4576 31', 'elo'],
    ['4576 32', 'elo'],
    ['4576 33', 'visa'],
    ['5', null],
    ['50', null],
    ['5041 75', 'elo'],
    ['5066 98', null],
    ['5066 99', 'elo'],
    ['5067 78', 'elo'],
    ['5067 79', null],
    ['509', 'elo'],
    ['51', 'mastercard'],
    ['55', 'mastercard'],
    ['5555 5555 5555 4444', 'mastercard'],
    ['56', null],
    ['2', null],
    ['222', null],
    ['2220', null],
    ['2221', 'mastercard'],
    ['223', 'mastercard'],
    ['26', 'mastercard'],
    ['27', null],
    ['271', 'mastercard'],
    ['272', null],
    ['2720', 'mastercard'],
    ['2721', null],
    ['3', null],
    ['34', 'amex'],
    ['37', 'amex'],
    ['3782 822463 10005', 'amex'],
    ['30', null],
    ['305', 'diners'],
    ['306', null],
    ['36', 'diners'],
    ['38', null],
    ['3852', 'diners'],
    ['39', 'diners'],
    ['3841 00', 'hipercard'],
    ['3841 40', 'hipercard'],
    ['3841 60', 'hipercard'],
    ['3841 01', 'diners'],
    ['6062 82', 'hipercard'],
    ['6062 8256 2425 4001', 'hipercard'],
    ['3527', null],
    ['3528', 'jcb'],
    ['3530 1113 3330 0000', 'jcb'],
    ['3589', 'jcb'],
    ['3590', null],
    ['2131', 'jcb'],
    ['6', null],
    ['6011', 'discover'],
    ['644', 'discover'],
    ['65', null],
    ['6506', 'discover'],
    ['6277 80', 'elo'],
    ['6362 9700 0045 7013', 'elo'],
    ['6363 68', 'elo'],
    ['6500 31', 'elo'],
    ['6500 34', 'discover'],
    ['6504 05', 'elo'],
    ['6516 52', 'elo'],
    ['6550 20', 'discover'],
    ['6550 58', 'elo'],
    ['9', null],
  ])('"%s": %s', (number, brand) => {
    expect(cardBrand(number)).toBe(brand);
  });

  it('número completo fora das bandeiras conhecidas vira "other", não fica sem resposta', () => {
    const unknown = cardNumber('9', 16);
    expect(cardBrand(unknown.slice(0, 12))).toBeNull();
    expect(cardBrand(unknown)).toBe('other');
    expect(isValidCardNumber(unknown)).toBe(true);
  });

  it('Visa e Mastercard são as mesmas do servidor', () => {
    // Cópia de `_VISA_RE` e `_MASTERCARD_RE`, em backend/app/domain/documents.py.
    const visa = /^(?!40117[89]|431274|438935|451416|457393|45763[12])4\d{12}(?:\d{3}){0,2}$/;
    const mastercard = /^(?:5[1-5]\d{14}|2(?:22[1-9]|2[3-9]\d|[3-6]\d{2}|7[01]\d|720)\d{12})$/;
    const prefixes = `4 401177 401178 401179 401180 431273 431274 431275 438934 438935 438936 451415
      451416 451417 457392 457393 457394 457630 457631 457632 457633 50 504175 506699 506778 509000
      51 52 53 54 55 56 2 2131 2220 2221 2229 223 2299 23 26 270 271 2720 2721 300 305 34 36 37 38
      39 384100 384140 384160 3528 3589 6011 606282 627780 636297 636368 644 65 650031 650405 655058
      1800 62 7 8 9`.split(/\s+/);
    let compared = 0;
    for (const prefix of prefixes) {
      for (let length = 13; length <= 19; length++) {
        const number = cardNumber(prefix, length);
        const server = visa.test(number) || mastercard.test(number);
        const accepted = isValidCardNumber(number);
        const brand = cardBrand(number);
        expect(accepted || !server, `${number} recusado aqui e aceito lá`).toBe(true);
        if (accepted) {
          expect(brand === 'visa' || brand === 'mastercard', number).toBe(server);
          expect(brand, number).not.toBeNull();
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(200);
  });

  it.each<readonly [CardBrand | null, readonly number[]]>([
    ['amex', [4]],
    ['visa', [3]],
    ['elo', [3]],
    ['other', [3, 4]],
    [null, [3, 4]],
  ])('código de segurança de %s: %j números', (brand, lengths) => {
    expect(cvvLengths(brand)).toEqual(lengths);
    expect(maskCvv('123456', brand)).toHaveLength(Math.max(...lengths));
  });
});

describe('dígitos verificadores', () => {
  it.each([
    ['529.982.247-25', true],
    ['111.444.777-35', true],
    ['529.982.247-24', false],
    ['529.982.247-35', false],
    ['111.111.111-11', false],
    ['529.982.247', false],
    ['', false],
  ])('CPF %s: %s', (cpf, valid) => {
    expect(isValidCpf(cpf)).toBe(valid);
  });

  it.each([
    ['4111 1111 1111 1111', true],
    ['4000 0000 0000 0002', true],
    ['4222 2222 2222 2', true],
    ['3782 822463 10005', true],
    ['3056 9309 0259 04', true],
    ['5066 9911 1111 1118', true],
    ['4111 1111 1111 1112', false],
    ['0000 0000 0000 0000', false],
    ['4242', false],
    // Fecham o Luhn, mas nenhuma das bandeiras emite com esse tamanho.
    [cardNumber('4', 15), false],
    [cardNumber('51', 14), false],
    [cardNumber('37', 16), false],
  ])('cartão %s: %s', (number, valid) => {
    expect(isValidCardNumber(number)).toBe(valid);
  });

  it.each([
    ['(11) 99999-8888', true],
    ['(11) 3333-4444', true],
    ['(11) 89999-8888', false],
    ['(01) 99999-8888', false],
    ['(11) 9999', false],
  ])('telefone %s: %s', (phone, valid) => {
    expect(isValidPhone(phone)).toBe(valid);
  });

  it('validade: mês real e válido até o fim do mês impresso', () => {
    expect(parseExpiry('13/30')).toBeNull();
    expect(parseExpiry('05')).toBeNull();
    expect(parseExpiry('05/30')).toEqual({ month: '05', year: '2030' });
    const now = new Date('2026-12-31T12:00:00Z');
    expect(isExpired({ month: '12', year: '2026' }, now)).toBe(false);
    expect(isExpired({ month: '11', year: '2026' }, now)).toBe(true);
    expect(isExpired({ month: '01', year: '2027' }, now)).toBe(false);
  });
});
