import { drawTextCentered, textWidth } from './letters';
import { INK_INDEX } from './inks';
import { dithered, drawn, type Pixmap, seeded } from './pixmap';

const RED = INK_INDEX.flowerRed;

function picture(map: Pixmap): string[] {
  return Array.from({ length: map.height }, (_, y) =>
    Array.from({ length: map.width }, (__, x) => (map.at(x, y) === 0 ? '.' : '#')).join(''),
  );
}

describe('Pixmap', () => {
  it('corta o que sai da imagem em vez de vazar para a outra linha', () => {
    const map = drawn(4, 3, (it) => {
      it.rect('flowerRed', 2, -1, 9, 2);
    });
    expect(picture(map)).toEqual(['..##', '....', '....']);
    expect(map.at(-1, 0)).toBe(0);
    expect(map.at(4, 0)).toBe(0);
  });

  it('desenha caixa, elipse, reta e contorno', () => {
    expect(
      picture(
        drawn(4, 4, (it) => {
          it.disc('gold', 0, 0, 4);
        }),
      ),
    ).toEqual(['.##.', '####', '####', '.##.']);
    expect(
      picture(
        drawn(3, 3, (it) => {
          it.line('gold', 0, 0, 2, 2);
        }),
      ),
    ).toEqual(['#..', '.#.', '..#']);
    const boxed = drawn(3, 3, (it) => {
      it.box('outline', 'flowerRed', 0, 0, 3, 3);
    });
    expect(boxed.at(1, 1)).toBe(RED);
    expect(boxed.at(0, 1)).toBe(INK_INDEX.outline);
    boxed.clear(1, 1, 1, 1);
    expect(boxed.at(1, 1)).toBe(0);
    const ringed = drawn(3, 3, (it) => {
      it.dot('flowerRed', 1, 1);
      it.outline('outline');
    });
    expect(picture(ringed)).toEqual(['.#.', '###', '.#.']);
  });

  it('lê desenhos em texto, recusa cor desconhecida e carimba espelhado', () => {
    const flag = drawn(3, 1, (it) => {
      it.rows(['r..'], { r: 'flowerRed' }, 0, 0);
    });
    const both = drawn(6, 1, (it) => {
      it.stamp(flag, 0, 0);
      it.stamp(flag, 3, 0, true);
    });
    expect(picture(both)).toEqual(['#....#']);
    expect(() =>
      drawn(1, 1, (it) => {
        it.rows(['z'], {}, 0, 0);
      }),
    ).toThrow('Cor "z"');
  });
});

describe('pontilhado', () => {
  it('acende a proporção pedida e nunca nas pontas erradas', () => {
    const lit = (density: number): number =>
      Array.from({ length: 16 }, (_, i) => dithered(i % 4, i >> 2, density)).filter(Boolean).length;
    expect([0, 0.25, 0.5, 1].map(lit)).toEqual([0, 4, 8, 16]);
  });
});

describe('seeded', () => {
  it('repete a mesma sequência para a mesma semente', () => {
    const [a, b, c] = [seeded(7), seeded(7), seeded(8)];
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect(c()).not.toBe(first[0]);
    expect(first.every((value) => value >= 0 && value < 1)).toBe(true);
  });
});

describe('letreiro', () => {
  it('centraliza o texto', () => {
    const width = textWidth('SIM');
    const map = drawn(width + 4, 7, (it) => {
      drawTextCentered(it, 'SIM', (width + 4) / 2, 1, 'gold');
    });
    const columns = Array.from({ length: map.width }, (_, x) =>
      Array.from({ length: map.height }, (__, y) => map.at(x, y)).some((ink) => ink !== 0),
    );
    expect(columns.indexOf(true)).toBe(2);
    expect(columns.lastIndexOf(true)).toBe(map.width - 3);
  });
});
