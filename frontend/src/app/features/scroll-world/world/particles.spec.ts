import { confetti, firework, goldDust, luck } from './particles';

describe('partículas', () => {
  it('são função do tempo: o mesmo instante dá sempre o mesmo desenho', () => {
    expect(confetti(3.2, 30, 155, 318)).toEqual(confetti(3.2, 30, 155, 318));
    expect(goldDust(3.2, 20)).toEqual(goldDust(3.2, 20));
    expect(firework(3.2, 1)).toEqual(firework(3.2, 1));
    expect(confetti(3.2, 30, 155, 318)).not.toEqual(confetti(3.7, 30, 155, 318));
  });

  it('o sorteio fica entre 0 e 1 e varia com o índice', () => {
    const values = Array.from({ length: 200 }, (_, index) => luck(index, 3));
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(new Set(values).size).toBe(200);
  });

  it('usam sempre pixels inteiros', () => {
    for (let time = 0; time < 12; time += 0.17) {
      const all = [
        ...confetti(time, 12, 155, 318),
        ...goldDust(time, 12),
        ...firework(time, 0),
        ...firework(time, 3),
      ];
      expect(all.every(({ x, y }) => Number.isInteger(x) && Number.isInteger(y))).toBe(true);
    }
  });

  it('o confete não sai da altura da cena e a poeira sobe em volta dos noivos', () => {
    for (let time = 0; time < 30; time += 1.3) {
      expect(confetti(time, 40, 155, 318).every(({ y }) => y >= 0 && y <= 318)).toBe(true);
      expect(goldDust(time, 40).every(({ x, y }) => Math.abs(x) <= 51 && y <= -6 && y >= -80)).toBe(
        true,
      );
    }
  });

  it('cada fogo sobe, abre e apaga antes do próximo', () => {
    const sizes = Array.from({ length: 260 }, (_, step) => firework(step / 100, 0).length);
    expect(sizes).toContain(0);
    expect(sizes).toContain(3);
    expect(Math.max(...sizes)).toBeGreaterThan(20);
  });
});
