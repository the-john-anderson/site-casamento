import {
  cardBrand,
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
    [maskCardNumber, '41111', '4111 1'],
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
    ['3782 822463 10005', true],
    ['4111 1111 1111 1112', false],
    ['0000 0000 0000 0000', false],
    ['4242', false],
  ])('cartão %s: %s', (number, valid) => {
    expect(isValidCardNumber(number)).toBe(valid);
  });

  it.each([
    ['', null],
    ['4', 'visa'],
    ['4111 1111 1111 1111', 'visa'],
    ['4011 77', 'visa'],
    ['4011 78', 'other'],
    ['4312 74', 'other'],
    ['4389 35', 'other'],
    ['4514 16', 'other'],
    ['4573 93', 'other'],
    ['4576 32', 'other'],
    ['4576 33', 'visa'],
    ['5', null],
    ['50', 'other'],
    ['51', 'mastercard'],
    ['5555 5555 5555 4444', 'mastercard'],
    ['56', 'other'],
    ['2', null],
    ['21', 'other'],
    ['22', null],
    ['222', null],
    ['2220', 'other'],
    ['2221', 'mastercard'],
    ['223', 'mastercard'],
    ['23', 'mastercard'],
    ['26', 'mastercard'],
    ['27', null],
    ['271', 'mastercard'],
    ['272', null],
    ['2720', 'mastercard'],
    ['2721', 'other'],
    ['273', 'other'],
    ['28', 'other'],
    ['3', 'other'],
    ['6', 'other'],
  ])('bandeira de "%s": %s', (number, brand) => {
    expect(cardBrand(number)).toBe(brand);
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
