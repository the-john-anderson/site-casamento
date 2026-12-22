import { FullDatePipe, relativeDate } from './dates';

describe('datas', () => {
  const now = new Date(2027, 4, 29, 10, 30).getTime();
  const at = (...parts: [number, number, number, number, number]): string =>
    new Date(...parts).toISOString();

  it.each([
    [at(2027, 4, 29, 10, 35), 'agora mesmo'],
    [at(2027, 4, 29, 10, 30), 'agora mesmo'],
    [at(2027, 4, 29, 10, 25), 'há 5 minutos'],
    [at(2027, 4, 29, 8, 0), 'há 2 horas'],
    [at(2027, 4, 28, 23, 0), 'ontem'],
    [at(2027, 4, 26, 9, 0), 'há 3 dias'],
    [at(2027, 4, 14, 9, 0), 'há 2 semanas'],
    [at(2027, 1, 20, 9, 0), 'há 3 meses'],
    [at(2025, 4, 1, 9, 0), 'há 2 anos'],
  ])('%s vira "%s"', (iso, expected) => {
    expect(relativeDate(iso, now)).toBe(expected);
  });

  it('mostra a data completa', () => {
    const iso = at(2027, 4, 29, 10, 30);
    expect(new FullDatePipe().transform(iso)).toContain('29 de maio de 2027');
    expect(new FullDatePipe().transform(iso, 'short')).toContain('29/05/2027');
  });
});
