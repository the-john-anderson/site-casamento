import { cents } from '../../core/money/money';
import { AmountState, captionFor } from './amount-state';

const item = {
  price: cents(320_000),
  captions: [
    { min_percent: 1, text: 'botão' },
    { min_percent: 15, text: 'almofada' },
    { min_percent: 100, text: 'inteiro' },
  ],
  overkill_caption: 'patrão',
};
const MAX = cents(5_000_000);

describe('captionFor', () => {
  it.each([
    [1, 'botão'],
    [47_999, 'botão'],
    [48_000, 'almofada'],
    [319_999, 'almofada'],
    [320_000, 'inteiro'],
    [320_001, 'patrão'],
  ])('%i centavos: %s', (amount, text) => {
    expect(captionFor(item, cents(amount))).toBe(text);
  });
});

describe('AmountState', () => {
  const create = (initial = 112_000): AmountState => new AmountState(item, cents(initial), MAX);

  it('começa com slider, texto e legenda no mesmo valor', () => {
    const state = create();
    expect([state.sliderValue(), state.text(), state.caption()]).toEqual([
      35,
      '1.120,00',
      'almofada',
    ]);
    expect(state.isAtPercent(35)).toBe(true);
    expect(state.description()).toBe('R$\u00a01.120,00, 35% do presente. almofada');
  });

  it('slider e chips mudam o texto, e todo percentual volta igual', () => {
    const state = create();
    for (let percent = 1; percent <= 100; percent++) {
      state.setPercent(percent);
      expect(state.sliderValue()).toBe(percent);
    }
    expect(state.text()).toBe('3.200,00');
    expect(state.overkill()).toBe(false);
  });

  it('digitar move o slider sem mexer no texto; sair do campo arruma', () => {
    const state = create();
    state.type('1.234,5');
    expect([state.amount(), state.sliderValue(), state.text()]).toEqual([123_450, 38, '1.234,5']);
    expect(state.isAtPercent(38)).toBe(false);
    state.commitText();
    expect(state.text()).toBe('1.234,50');
  });

  it('acima de 100% vira Overkill com o slider parado no fim', () => {
    const state = create();
    state.type('4000');
    expect([state.overkill(), state.sliderValue(), state.caption()]).toEqual([true, 100, 'patrão']);
    expect(state.description()).toContain('acima do preço cheio');
    state.setPercent(50);
    expect(state.overkill()).toBe(false);
  });

  it.each(['', 'abc', '0', '1.2.3'])('"%s" só vira erro ao sair do campo', (text) => {
    const state = create();
    state.type(text);
    expect(state.valid()).toBe(false);
    expect(state.error()).toBeNull();
    expect(state.amount()).toBe(112_000);
    state.commitText();
    expect(state.error()).toContain('Digite um valor');
    expect(state.text()).toBe(text);
    state.type('50');
    expect([state.valid(), state.error()]).toEqual([true, null]);
  });

  it('valor ilegível apaga o percentual e a piada do valor anterior', () => {
    const state = create();
    state.type('9999');
    expect(state.overkill()).toBe(true);
    state.type('0');
    expect([state.percent(), state.overkill(), state.sliderValue()]).toEqual([null, false, 1]);
    expect(state.caption()).not.toBe('patrão');
    expect(state.description()).toBe(`Sem valor. ${state.caption()}`);
    state.type('1120');
    expect([state.percent(), state.caption()]).toEqual([35, 'almofada']);
  });

  it('avisa na hora quando passa do máximo por pedido', () => {
    const state = create();
    state.type('50000,01');
    expect(state.valid()).toBe(false);
    expect(state.error()).toContain('R$\u00a050.000,00');
  });
});
