import {
  ADD_TO_BAG_NOTES,
  BACK_NOTES,
  BROKE_NOTES,
  CLICK_VARIATIONS,
  clickNotesForStep,
  COIN_SCALE_NOTES,
  coinPairForPercent,
  INSPECT_NOTES,
  LEVEL_UP_DURATION_SECONDS,
  LEVEL_UP_NOTES,
  MESSAGE_COMMON_NOTES,
  MESSAGE_IMMORTAL_NOTES,
  OVERKILL_NOTES,
  PHASE_NOTES,
  POWER_ON_NOTES,
} from './sound-effects';

describe('sound-effects', () => {
  it('sobe a moedinha na escala pentatônica de 0% a 100% e limita fora da faixa', () => {
    const indexes = Array.from({ length: 101 }, (_, percent) => {
      const [first, second] = coinPairForPercent(percent);
      const firstIndex = COIN_SCALE_NOTES.indexOf(first);
      const secondIndex = COIN_SCALE_NOTES.indexOf(second);
      expect(firstIndex).toBeGreaterThanOrEqual(0);
      expect(secondIndex).toBeGreaterThan(firstIndex);
      return firstIndex;
    });
    indexes.reduce((prev, curr) => {
      expect(curr).toBeGreaterThanOrEqual(prev);
      return curr;
    });
    expect(indexes[100]).toBeGreaterThan(indexes[0] ?? 0);
    expect(coinPairForPercent(-50)).toEqual(coinPairForPercent(0));
    expect(coinPairForPercent(900)).toEqual(coinPairForPercent(100));
  });

  it('varia melodicamente o som de clique dentro da escala', () => {
    const first = clickNotesForStep(0);
    const second = clickNotesForStep(1);
    expect(first).not.toEqual(second);
    expect(clickNotesForStep(CLICK_VARIATIONS.length)).toEqual(first);
    expect(clickNotesForStep(-1)).toEqual(clickNotesForStep(CLICK_VARIATIONS.length - 1));
  });

  it('define add-to-bag com B5 → E6 na voz FM + confirmação harmônica e level-up polifônico', () => {
    const leadNotes = ADD_TO_BAG_NOTES.filter((note) => note.voice === 'lead').map(
      (note) => note.notes,
    );
    expect(leadNotes).toEqual(['B5', 'E6']);
    expect(ADD_TO_BAG_NOTES.some((note) => note.voice === 'warm')).toBe(true);

    const voices = new Set(LEVEL_UP_NOTES.map((note) => note.voice));
    expect(voices).toEqual(new Set(['lead', 'warm', 'bass']));
    const end = Math.max(...LEVEL_UP_NOTES.map((note) => note.at + note.duration));
    expect(end).toBeCloseTo(LEVEL_UP_DURATION_SECONDS, 1);

    for (const effect of [
      POWER_ON_NOTES,
      PHASE_NOTES,
      INSPECT_NOTES,
      BROKE_NOTES,
      BACK_NOTES,
      MESSAGE_COMMON_NOTES,
      MESSAGE_IMMORTAL_NOTES,
      OVERKILL_NOTES,
    ]) {
      expect(effect.length).toBeGreaterThan(0);
    }
  });
});
