/** Partituras dos efeitos sonoros. Só dados e contas: quem toca é o WebAudio. */

export interface Note {
  /** Segundos desde o começo do efeito. */
  readonly at: number;
  readonly duration: number;
  readonly frequency: number;
  readonly wave: OscillatorType;
  readonly gain: number;
  /** Frequência final, para notas que escorregam. */
  readonly slideTo?: number;
}

const A4_MIDI = 69;
const COIN_BASE_MIDI = 72;
const COIN_STEPS = 15;
const PENTATONIC = [0, 2, 4, 7, 9] as const;
const SEMITONES_PER_OCTAVE = 12;

export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - A4_MIDI) / SEMITONES_PER_OCTAVE);
}

/** 0% a 100% sobe três oitavas de escala pentatônica: arrastar o slider sempre soa afinado. */
export function coinFrequency(percent: number): number {
  const ratio = Math.min(Math.max(percent, 0), 100) / 100;
  const step = Math.round(ratio * COIN_STEPS);
  const octave = Math.floor(step / PENTATONIC.length);
  const degree = PENTATONIC[step % PENTATONIC.length] ?? 0;
  return midiToFrequency(COIN_BASE_MIDI + octave * SEMITONES_PER_OCTAVE + degree);
}

export const CLICK: readonly Note[] = [
  { at: 0, duration: 0.03, frequency: 620, wave: 'square', gain: 0.16 },
  { at: 0.03, duration: 0.045, frequency: 930, wave: 'square', gain: 0.13 },
];

export function coinNotes(percent: number): readonly Note[] {
  const frequency = coinFrequency(percent);
  return [
    { at: 0, duration: 0.05, frequency, wave: 'square', gain: 0.13 },
    { at: 0.05, duration: 0.16, frequency: frequency * 1.5, wave: 'square', gain: 0.13 },
  ];
}

/** Acima de 100%: chuva de moedas com um tombo de grave, porque o bolso também sentiu. */
export const OVERKILL: readonly Note[] = [
  ...[84, 88, 91, 96, 100, 103].map((midi, index) => ({
    at: index * 0.045,
    duration: 0.11,
    frequency: midiToFrequency(midi),
    wave: 'square' as const,
    gain: 0.12,
  })),
  { at: 0, duration: 0.36, frequency: 190, slideTo: 48, wave: 'sawtooth', gain: 0.2 },
];

export const ADD_TO_BAG: readonly Note[] = [
  { at: 0, duration: 0.11, frequency: 300, slideTo: 880, wave: 'triangle', gain: 0.4 },
  { at: 0.12, duration: 0.05, frequency: 220, slideTo: 130, wave: 'square', gain: 0.18 },
  { at: 0.18, duration: 0.07, frequency: midiToFrequency(79), wave: 'square', gain: 0.12 },
  { at: 0.25, duration: 0.14, frequency: midiToFrequency(84), wave: 'square', gain: 0.12 },
];

const BEAT = 0.36;

/** [batida, duração em batidas, nota MIDI] */
type Score = readonly (readonly [number, number, number])[];

function voice(score: Score, wave: OscillatorType, gain: number): Note[] {
  return score.map(([beat, length, midi]) => ({
    at: beat * BEAT,
    duration: length * BEAT * 0.94,
    frequency: midiToFrequency(midi),
    wave,
    gain,
  }));
}

// Melodia original em ré maior: pergunta curta, resposta que sobe e acorde final aberto.
const LEAD: Score = [
  [0, 0.25, 74],
  [0.25, 0.25, 76],
  [0.5, 0.25, 78],
  [0.75, 0.7, 81],
  [1.5, 0.25, 79],
  [1.75, 0.25, 78],
  [2, 0.5, 83],
  [2.5, 0.25, 81],
  [2.75, 0.25, 85],
  [3, 2, 86],
];
const HARMONY: Score = [
  [0.75, 0.7, 78],
  [2, 0.5, 79],
  [2.5, 0.5, 76],
  [3, 2, 81],
  [3.12, 1.88, 78],
];
const BASS: Score = [
  [0, 0.7, 50],
  [0.75, 0.7, 57],
  [1.5, 0.45, 55],
  [2, 0.45, 52],
  [2.5, 0.45, 57],
  [3, 2, 50],
];

export const LEVEL_UP: readonly Note[] = [
  ...voice(LEAD, 'square', 0.17),
  ...voice(HARMONY, 'square', 0.07),
  ...voice(BASS, 'triangle', 0.34),
];

export function soundLength(notes: readonly Note[]): number {
  return Math.max(0, ...notes.map((note) => note.at + note.duration));
}
