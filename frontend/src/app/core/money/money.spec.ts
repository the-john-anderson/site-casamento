import {
  amountFromPercent,
  cents,
  formatBrl,
  formatBrlNumber,
  isOverkill,
  parseApiMoney,
  parseBrlInput,
  percentFromAmount,
  sumCents,
  toApiMoney,
} from './money';

describe('money', () => {
  it.each([
    ['0.00', 0],
    ['0.01', 1],
    ['50.00', 5000],
    ['9999999.99', 999_999_999],
  ])('converte %s do contrato nos dois sentidos', (text, value) => {
    expect(parseApiMoney(text)).toBe(value);
    expect(toApiMoney(cents(value))).toBe(text);
  });

  it.each(['50', '50.0', '50,00', '-1.00', '1e3', '12345678.00', '', ' 1.00'])(
    'recusa %j fora do formato do contrato',
    (text) => {
      expect(parseApiMoney(text)).toBeNull();
    },
  );

  it.each([
    [0, 'R$\u00a00,00'],
    [7, 'R$\u00a00,07'],
    [99_999, 'R$\u00a0999,99'],
    [123_456, 'R$\u00a01.234,56'],
    [999_999_999, 'R$\u00a09.999.999,99'],
  ])('formata %i centavos', (value, text) => {
    expect(formatBrl(cents(value))).toBe(text);
  });

  it.each([
    ['50', 5000],
    ['50,', 5000],
    ['50,5', 5050],
    ['12.50', 1250],
    ['1.234', 123_400],
    ['1.234,56', 123_456],
    ['R$ 1.234,56', 123_456],
    ['1234567,89', 123_456_789],
    ['0', 0],
  ])('lê %j digitado', (text, value) => {
    expect(parseBrlInput(text)).toBe(value);
  });

  it.each(['', 'abc', '-5', '1,234', '1.23.4', '1.234.56', '99999999', '١٢', '1e5', ',5'])(
    'recusa %j digitado',
    (text) => {
      expect(parseBrlInput(text)).toBeNull();
    },
  );

  it('lê de volta o que formata', () => {
    for (const value of [1, 99, 100, 12_345, 1_000_000, 999_999_999]) {
      expect(parseBrlInput(formatBrlNumber(cents(value)))).toBe(value);
    }
  });

  it('arredonda half-up para o centavo, com piso de 1 centavo', () => {
    expect(amountFromPercent(cents(3550), 33)).toBe(1172); // 1171,5
    expect(amountFromPercent(cents(3510), 33)).toBe(1158); // 1158,3
    expect(amountFromPercent(cents(10), 1)).toBe(1);
    expect(amountFromPercent(cents(320_000), 150)).toBe(480_000);
  });

  it('volta ao mesmo percentual depois de arredondar', () => {
    for (const price of [100, 101, 3510, 3999, 320_000, 450_001]) {
      for (let percent = 1; percent <= 250; percent++) {
        const amount = amountFromPercent(cents(price), percent);
        expect(percentFromAmount(cents(price), amount)).toBe(percent);
      }
    }
  });

  it('só chega a 100% com o presente inteiro, e Overkill começa 1 centavo depois', () => {
    const price = cents(320_000);
    expect(percentFromAmount(price, cents(319_999))).toBe(99);
    expect(percentFromAmount(price, price)).toBe(100);
    expect(percentFromAmount(price, cents(1))).toBe(1);
    expect(isOverkill(price, price)).toBe(false);
    expect(isOverkill(price, cents(320_001))).toBe(true);
  });

  it('soma e recusa valores que não são centavos inteiros', () => {
    expect(sumCents([cents(10), cents(20)])).toBe(30);
    expect(() => cents(1.5)).toThrow(RangeError);
    expect(() => cents(-1)).toThrow(RangeError);
    expect(() => cents(Number.NaN)).toThrow(RangeError);
    expect(() => amountFromPercent(cents(100), 1.5)).toThrow(RangeError);
  });
});
