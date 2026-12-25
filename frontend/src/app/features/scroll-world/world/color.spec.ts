import { luminance, mixColors, parseHex } from './color';
import { inkColor, inkTable, LIGHTS, relight } from './inks';
import { skyColors, SKY_TILE, paintSky } from './sky';

describe('mixColors', () => {
  const day = parseHex('#2583e4');
  const dusk = parseHex('#ffbc55');

  it('devolve as pontas intactas', () => {
    expect(mixColors(day, dusk, 0)).toEqual(day);
    expect(mixColors(day, dusk, 1)).toEqual(dusk);
    expect(mixColors(day, dusk, 7)).toEqual(dusk);
  });

  it('no meio do caminho fica entre as duas no brilho', () => {
    const middle = luminance(mixColors(day, dusk, 0.5));
    expect(middle).toBeGreaterThan(luminance(day));
    expect(middle).toBeLessThan(luminance(dusk));
  });
});

describe('céu', () => {
  it('muda aos poucos: nenhum passo da rolagem dá um salto de cor', () => {
    let previous = skyColors(0);
    for (let step = 1; step <= 1000; step += 1) {
      const next = skyColors(step / 1000);
      expect(next).toHaveLength(5);
      next.forEach((color, index) => {
        color.forEach((channel, part) => {
          expect(Math.abs(channel - (previous[index]?.[part] ?? 0))).toBeLessThan(8);
        });
      });
      previous = next;
    }
  });

  it('escurece do dia à noite', () => {
    const zenith = [0, 0.6, 1].map((at) => luminance(skyColors(at)[0] ?? [0, 0, 0]));
    expect(zenith).toEqual([...zenith].sort((a, b) => b - a));
  });

  it('pinta a tira inteira, opaca, do zênite ao horizonte', () => {
    const height = 98;
    const pixels = new Uint8ClampedArray(SKY_TILE * height * 4);
    const colors = skyColors(0);
    paintSky(pixels, height, colors);
    expect(pixels.filter((_, index) => index % 4 === 3).every((alpha) => alpha === 255)).toBe(true);
    expect([...pixels.slice(0, 3)]).toEqual(colors[0]);
    expect([...pixels.slice(-4, -1)]).toEqual(colors.at(-1));
  });
});

describe('tintas', () => {
  it('à noite tudo escurece, menos o que acende', () => {
    expect(luminance(inkColor('brick', 'night'))).toBeLessThan(luminance(inkColor('brick', 'day')));
    expect(inkColor('lamp', 'night')).toEqual(parseHex('#fff3b8'));
  });

  it('de dia a cor é a da paleta', () => {
    expect(relight([10, 20, 30], 'day')).toEqual([10, 20, 30]);
    expect(relight([10, 20, 30], 'night', 0)).toEqual([10, 20, 30]);
  });

  it('a tabela de cada luz é montada uma vez e o zero é transparente', () => {
    for (const light of LIGHTS) {
      expect(inkTable(light)).toBe(inkTable(light));
      expect(inkTable(light)[0]).toBe(0);
    }
  });
});
