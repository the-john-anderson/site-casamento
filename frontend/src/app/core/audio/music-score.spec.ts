import {
  ARP_PART,
  BASS_PART,
  BELLS_PART,
  BRASS_PART,
  CELESTA_PART,
  COUNTER_PART,
  durationSeconds,
  HIHAT_PART,
  isCalmNote,
  KICK_PART,
  MUSIC_BARS,
  MUSIC_BPM,
  PAD_PART,
  SCENE_MIX,
  type ScoreNote,
  SNARE_PART,
  STEPS_PER_BAR,
} from './music-score';
import { noteToMidi } from './voices';

function barOf({ step }: { readonly step: number }): number {
  return Math.floor(step / STEPS_PER_BAR);
}

function midiNotes({ notes }: ScoreNote): readonly number[] {
  return (typeof notes === 'string' ? [notes] : notes).map(noteToMidi);
}

function sixteenths({ duration }: ScoreNote): number {
  return Math.round((durationSeconds(duration) * MUSIC_BPM * 4) / 60);
}

describe('music-score', () => {
  it('tem andamento alegre (~124 BPM), pelo menos 16 compassos e duas seções contrastantes', () => {
    expect(MUSIC_BPM).toBe(124);
    expect(MUSIC_BARS).toBeGreaterThanOrEqual(16);

    const bars = new Set(CELESTA_PART.map((event) => barOf(event)));
    expect(bars.size).toBe(MUSIC_BARS);

    const sectionA = CELESTA_PART.filter((event) => barOf(event) < 8).map((event) => event.notes);
    const sectionB = CELESTA_PART.filter((event) => barOf(event) >= 16).map((event) => event.notes);
    expect(sectionA.length).toBeGreaterThan(20);
    expect(sectionB.length).toBeGreaterThan(20);
    expect(sectionA).not.toEqual(sectionB);
  });

  it('preenche todas as 4 camadas sincronizadas dentro dos 24 compassos', () => {
    const parts = [
      CELESTA_PART,
      PAD_PART,
      BASS_PART,
      ARP_PART,
      KICK_PART,
      SNARE_PART,
      HIHAT_PART,
      COUNTER_PART,
      BRASS_PART,
      BELLS_PART,
    ];
    for (const part of parts) {
      expect(part.length).toBeGreaterThan(0);
      for (const event of part) {
        const bar = barOf(event);
        expect(bar).toBeGreaterThanOrEqual(0);
        expect(bar).toBeLessThan(MUSIC_BARS);
      }
    }
  });

  it('ativa as camadas certas e abre o filtro progressivamente por cena', () => {
    const activeCount = (layers: readonly [number, number, number, number]): number =>
      layers.filter((gain) => gain > 0).length;

    expect(activeCount(SCENE_MIX.title.layers)).toBe(1);
    expect(SCENE_MIX.title.layers[0]).toBeGreaterThan(0);
    expect(activeCount(SCENE_MIX['phase-1'].layers)).toBe(1);
    expect(activeCount(SCENE_MIX['phase-2'].layers)).toBe(2);
    expect(activeCount(SCENE_MIX['phase-3'].layers)).toBe(3);
    expect(activeCount(SCENE_MIX.shop.layers)).toBe(4);
    expect(activeCount(SCENE_MIX.checkout.layers)).toBe(1);

    expect(SCENE_MIX.title.filterHz).toBeLessThan(SCENE_MIX['phase-2'].filterHz);
    expect(SCENE_MIX['phase-2'].filterHz).toBeLessThan(SCENE_MIX['phase-3'].filterHz);
    expect(SCENE_MIX['phase-3'].filterHz).toBeLessThan(SCENE_MIX.shop.filterHz);
    expect(SCENE_MIX.checkout.filterHz).toBeLessThan(SCENE_MIX.title.filterHz);
    expect(SCENE_MIX.checkout.musicGain).toBeLessThan(SCENE_MIX.shop.musicGain * 0.5);
  });

  it('troca de acorde com todos juntos: arpejo e metais nunca raspam no pad', () => {
    // Nona menor (13 semitons) entre o pad e uma nota longa soa como erro, não como tempero.
    const padAt = (step: number): readonly number[] =>
      PAD_PART.filter(
        (chord) => chord.step <= step && step < chord.step + sixteenths(chord),
      ).flatMap(midiNotes);
    for (const event of [...BRASS_PART, ...BELLS_PART, ...COUNTER_PART]) {
      for (const note of midiNotes(event)) {
        for (const pad of padAt(event.step)) {
          expect([1, 13], `compasso ${barOf(event)}`).not.toContain(Math.abs(note - pad));
        }
      }
    }
  });

  it('guarda para o arranjo calmo só as notas longas, sem esvaziar a melodia', () => {
    const calm = CELESTA_PART.filter(isCalmNote);
    expect(calm.length).toBeGreaterThan(MUSIC_BARS);
    expect(calm.length).toBeLessThan(CELESTA_PART.length * 0.7);
    expect(new Set(calm.map(barOf)).size).toBe(MUSIC_BARS);
    expect(PAD_PART.every(isCalmNote)).toBe(true);
  });

  it('converte figuras em segundos no andamento da trilha', () => {
    expect(durationSeconds('4n')).toBeCloseTo(60 / MUSIC_BPM);
    expect(durationSeconds('8n.')).toBeCloseTo((60 / MUSIC_BPM) * 0.75);
  });
});
