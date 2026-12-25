import { changedPixels, paintPixels, toLayers } from './pixel-art';

const PALETTE = { a: '#111111', b: '#222222' };

describe('pixel art', () => {
  it('junta os pixels vizinhos e faz um caminho por cor', () => {
    expect(toLayers(['.aab', 'a..b'], PALETTE)).toEqual([
      { color: '#111111', d: 'M1 0h2v1H1zM0 1h1v1H0z' },
      { color: '#222222', d: 'M3 0h1v1H3zM3 1h1v1H3z' },
    ]);
  });

  it('pinta no canvas a partir de um ponto', () => {
    const calls: unknown[] = [];
    const brush = {
      fillStyle: '',
      fillRect: (...args: number[]): void => {
        calls.push([brush.fillStyle, ...args]);
      },
    };
    const context = brush as unknown as CanvasRenderingContext2D;
    paintPixels(context, ['.a', 'bb'], PALETTE, 10, 20);
    expect(calls).toEqual([
      ['#111111', 11, 20, 1, 1],
      ['#222222', 10, 21, 2, 1],
    ]);
  });

  it('separa só os pixels que mudam de um quadro para o outro', () => {
    expect(changedPixels(['aab', 'b.a'], ['aba', 'b.a'])).toEqual(['.ba', '...']);
  });

  it('recusa cor fora da paleta', () => {
    expect(() => toLayers(['?'], PALETTE)).toThrow('Cor "?"');
  });
});
