import { type MusicScene } from './audio-service';

/** Andamento da trilha: alegre e nostálgico, em compasso 4/4. */
export const MUSIC_BPM = 124;

/** Número total de compassos do loop (seções A, A' e ponte B). */
export const MUSIC_BARS = 24;

/** Duração da rampa de entrada/saída de cada camada e do filtro, em segundos. */
export const LAYER_RAMP_SECONDS = 0.8;

/** Ganho da música durante a fanfarra de pagamento confirmado (ducking). */
export const LEVEL_UP_DUCK_GAIN = 0.14;

/** Figuras usadas na partitura e quantas semicolcheias cada uma dura. */
const SIXTEENTHS = {
  '32n': 0.5,
  '16n': 1,
  '8n': 2,
  '8n.': 3,
  '4n': 4,
  '4n.': 6,
  '2n': 8,
  '2n.': 12,
} as const;
export type Duration = keyof typeof SIXTEENTHS;

/** Semicolcheias no compasso e no loop inteiro. */
export const STEPS_PER_BAR = 16;
export const LOOP_STEPS = MUSIC_BARS * STEPS_PER_BAR;

export function durationSeconds(duration: Duration): number {
  return (SIXTEENTHS[duration] * 60) / MUSIC_BPM / 4;
}

/** Nota ou acorde da partitura; `step` conta semicolcheias desde o começo do loop. */
export interface ScoreNote {
  readonly step: number;
  readonly notes: string | readonly string[];
  readonly duration: Duration;
  readonly velocity: number;
}

/** Toque de percussão. */
export interface DrumHit {
  readonly step: number;
  readonly velocity: number;
}

/** Níveis de mistura e abertura do filtro para cada cena do site. */
export interface SceneMix {
  readonly layers: readonly [number, number, number, number];
  readonly filterHz: number;
  readonly musicGain: number;
  /** Só as notas longas: a melodia respira na hora de pagar. */
  readonly calm: boolean;
}

/**
 * Mapeamento de cena → camadas ativas, abertura do filtro passa-baixas e ganho geral da trilha.
 * `title` e `phase-1` deixam só a camada 1 (íntimo); `phase-2` soma baixo e arpejos;
 * `phase-3` soma percussão e contracanto abrindo o filtro; `shop` traz a orquestra cheia em
 * volume equilibrado; `checkout` recua para arranjo calmo e bem baixinho.
 */
export const SCENE_MIX: Readonly<Record<MusicScene, SceneMix>> = {
  title: { layers: [0.88, 0, 0, 0], filterHz: 2300, musicGain: 0.85, calm: false },
  'phase-1': { layers: [0.95, 0, 0, 0], filterHz: 2900, musicGain: 0.9, calm: false },
  'phase-2': { layers: [0.9, 0.82, 0, 0], filterHz: 4800, musicGain: 0.92, calm: false },
  'phase-3': { layers: [0.85, 0.8, 0.84, 0], filterHz: 8200, musicGain: 0.94, calm: false },
  shop: { layers: [0.78, 0.76, 0.78, 0.7], filterHz: 12800, musicGain: 0.92, calm: false },
  checkout: { layers: [0.95, 0, 0, 0], filterHz: 1700, musicGain: 0.43, calm: true },
};

/** Nota que continua no arranjo calmo: de semínima para cima. */
export function isCalmNote({ duration }: ScoreNote): boolean {
  return SIXTEENTHS[duration] >= 4;
}

/** Semicolcheia do loop em que cai a colcheia `eighth` do compasso `bar`. */
function at(bar: number, eighth: number): number {
  return bar * STEPS_PER_BAR + eighth * 2;
}

/**
 * Harmonia dos 24 compassos em Ré Maior, uma linha por acorde: compasso e colcheia em que ele entra,
 * pad, arpejo, baixo (tônica, quinta e passagem) e, quando tocam, metais e sino. Pad, arpejo, baixo e metais
 * leem daqui, então trocam de acorde sempre juntos, mesmo no meio do compasso.
 */
interface Chord {
  readonly bar: number;
  readonly from: 0 | 4;
  readonly until: 4 | 8;
  readonly pad: readonly string[];
  readonly arp: readonly string[];
  readonly bass: readonly string[];
  readonly brass: readonly string[];
  readonly bell: string;
}

function chord(
  bar: number,
  half: 'inteiro' | 'começo' | 'fim',
  pad: string,
  arp: string,
  bass: string,
  brass = '',
  bell = '',
): Chord {
  const list = (notes: string): readonly string[] => (notes ? notes.split(' ') : []);
  return {
    bar,
    from: half === 'fim' ? 4 : 0,
    until: half === 'começo' ? 4 : 8,
    pad: list(pad),
    arp: list(arp),
    bass: list(bass),
    brass: list(brass),
    bell,
  };
}

const HARMONY: readonly Chord[] = [
  // Seção A: praça da manhã
  chord(0, 'inteiro', 'D3 F#3 A3 E4', 'D4 F#4 A4 C#5', 'D2 A2 F#2', 'D4 F#4 A4', 'D6'),
  chord(1, 'inteiro', 'C#3 E3 A3', 'E4 A4 C#5 E5', 'C#2 A2 E2'),
  chord(2, 'inteiro', 'B2 D3 F#3 A3', 'D4 F#4 B4 D5', 'B1 F#2 D2', 'D4 F#4 B4'),
  chord(3, 'inteiro', 'F#3 A3 C#4 E4', 'F#4 A4 C#5 E5', 'F#2 C#3 A2'),
  chord(4, 'inteiro', 'G3 A3 B3 D4', 'G4 B4 D5 F#5', 'G2 D3 B2', 'G4 B4 D5', 'G5'),
  chord(5, 'inteiro', 'F#3 A3 D4', 'F#4 A4 D5 F#5', 'F#2 D3 A2'),
  chord(6, 'inteiro', 'E3 G3 B3 D4', 'E4 G4 B4 D5', 'E2 B2 G2', 'E4 G4 B4'),
  chord(7, 'inteiro', 'E3 G3 A3 C#4', 'E4 A4 C#5 G5', 'A1 E2 G2', 'E4 A4 C#5', 'A5'),

  // Seção A': passos juntos
  chord(8, 'inteiro', 'D3 F#3 A3', 'D4 F#4 A4 D5', 'D2 A2 F#2', 'D4 F#4 A4', 'D6'),
  chord(9, 'começo', 'C#3 F#3 A#3', 'F#4 A#4 C#5 F#5', 'A#1 F#2', 'F#4 A#4 C#5'),
  chord(9, 'fim', 'D3 F#3 B3', 'F#4 B4 D5 F#5', 'B1 D2', 'F#4 B4 D5'),
  chord(10, 'começo', 'B2 D3 F#3 A3', 'D4 F#4 A4 B4', 'B1 F#2'),
  chord(10, 'fim', 'D3 F#3 A3 C4', 'D4 F#4 A4 C5', 'A1 D2'),
  chord(11, 'inteiro', 'G3 A3 B3 D4', 'G4 B4 D5 F#5', 'G2 D3 B2', 'G4 B4 D5', 'B5'),
  chord(12, 'inteiro', 'G3 Bb3 D4 E4', 'G4 Bb4 D5 E5', 'G2 D3 Bb2', 'G4 Bb4 D5'),
  chord(13, 'começo', 'F#3 A3 D4', 'F#4 A4 D5 F#5', 'F#2 D3'),
  chord(13, 'fim', 'D#3 F#3 A3 B3', 'F#4 A4 B4 D#5', 'B1 F#2'),
  chord(14, 'começo', 'E3 G3 B3', 'E4 G4 B4 E5', 'E2 B2', 'E4 G4 B4'),
  chord(14, 'fim', 'E3 G3 A3 C#4', 'E4 G4 A4 C#5', 'A1 E2', 'E4 G4 C#5'),
  chord(15, 'inteiro', 'D3 E3 F#3 A3', 'D4 F#4 A4 E5', 'D2 A2 F#2', 'D4 F#4 A4', 'D6'),

  // Seção B: a ponte da festa até o altar
  chord(16, 'inteiro', 'G3 A3 B3 D4', 'G4 B4 D5 F#5', 'G2 D3 B2', 'G4 B4 D5', 'F#6'),
  chord(17, 'inteiro', 'G3 A3 C#4 E4', 'A4 C#5 E5 A5', 'G2 E3 A2', 'A4 C#5 E5'),
  chord(18, 'inteiro', 'F#3 A3 C#4 E4', 'F#4 A4 C#5 E5', 'F#2 C#3 A2'),
  chord(19, 'inteiro', 'B2 D3 F#3 A3', 'D4 F#4 B4 D5', 'B1 F#2 D2', 'F#4 B4 D5', 'B5'),
  chord(20, 'inteiro', 'E3 G3 B3 D4', 'E4 G4 B4 E5', 'E2 B2 G2', 'E4 G4 B4'),
  chord(21, 'começo', 'F#3 A3 C#4', 'F#4 A4 C#5 F#5', 'F#2 C#3', 'F#4 A4 C#5', 'A5'),
  chord(21, 'fim', 'G3 B3 D4', 'G4 B4 D5 G5', 'G2 D3', 'G4 B4 D5'),
  chord(22, 'inteiro', 'G#3 B3 D4 E4', 'G#4 B4 D5 E5', 'G#2 E3 B2', 'G#4 B4 E5'),
  chord(23, 'inteiro', 'E3 G3 A3 C#4', 'A4 C#5 E5 G5', 'A1 E2 G2', 'A4 C#5 E5', 'A5'),
];

/** Camada 1A: melodia principal original na celesta / caixinha de música (24 compassos). */
export const CELESTA_PART: readonly ScoreNote[] = [
  // Seção A (0..7)
  { step: at(0, 0), notes: 'F#5', duration: '8n', velocity: 0.78 },
  { step: at(0, 1), notes: 'A5', duration: '8n', velocity: 0.8 },
  { step: at(0, 2), notes: 'B5', duration: '4n', velocity: 0.88 },
  { step: at(0, 4), notes: 'A5', duration: '8n', velocity: 0.76 },
  { step: at(0, 5), notes: 'F#5', duration: '8n', velocity: 0.72 },
  { step: at(0, 6), notes: 'E5', duration: '4n', velocity: 0.75 },

  { step: at(1, 0), notes: 'E5', duration: '8n', velocity: 0.72 },
  { step: at(1, 1), notes: 'F#5', duration: '8n', velocity: 0.78 },
  { step: at(1, 2), notes: 'A5', duration: '4n.', velocity: 0.86 },
  { step: at(1, 5), notes: 'G5', duration: '8n', velocity: 0.74 },
  { step: at(1, 6), notes: 'F#5', duration: '4n', velocity: 0.76 },

  { step: at(2, 0), notes: 'D5', duration: '8n', velocity: 0.74 },
  { step: at(2, 1), notes: 'F#5', duration: '8n', velocity: 0.78 },
  { step: at(2, 2), notes: 'A5', duration: '8n', velocity: 0.82 },
  { step: at(2, 3), notes: 'B5', duration: '8n', velocity: 0.86 },
  { step: at(2, 4), notes: 'A5', duration: '4n', velocity: 0.8 },
  { step: at(2, 6), notes: 'F#5', duration: '4n', velocity: 0.72 },

  { step: at(3, 0), notes: 'E5', duration: '4n.', velocity: 0.78 },
  { step: at(3, 3), notes: 'D5', duration: '8n', velocity: 0.72 },
  { step: at(3, 4), notes: 'C#5', duration: '4n.', velocity: 0.74 },

  { step: at(4, 0), notes: 'B4', duration: '8n', velocity: 0.72 },
  { step: at(4, 1), notes: 'D5', duration: '8n', velocity: 0.78 },
  { step: at(4, 2), notes: 'G5', duration: '4n', velocity: 0.86 },
  { step: at(4, 4), notes: 'F#5', duration: '8n', velocity: 0.78 },
  { step: at(4, 5), notes: 'D5', duration: '8n', velocity: 0.74 },
  { step: at(4, 6), notes: 'B4', duration: '4n', velocity: 0.72 },

  { step: at(5, 0), notes: 'A4', duration: '8n', velocity: 0.7 },
  { step: at(5, 1), notes: 'D5', duration: '8n', velocity: 0.76 },
  { step: at(5, 2), notes: 'F#5', duration: '4n.', velocity: 0.86 },
  { step: at(5, 5), notes: 'E5', duration: '8n', velocity: 0.74 },
  { step: at(5, 6), notes: 'D5', duration: '4n', velocity: 0.76 },

  { step: at(6, 0), notes: 'G5', duration: '8n', velocity: 0.8 },
  { step: at(6, 1), notes: 'F#5', duration: '8n', velocity: 0.78 },
  { step: at(6, 2), notes: 'E5', duration: '8n', velocity: 0.74 },
  { step: at(6, 3), notes: 'D5', duration: '8n', velocity: 0.72 },
  { step: at(6, 4), notes: 'E5', duration: '4n', velocity: 0.78 },
  { step: at(6, 6), notes: 'G5', duration: '4n', velocity: 0.82 },

  { step: at(7, 0), notes: 'A5', duration: '4n.', velocity: 0.86 },
  { step: at(7, 3), notes: 'G5', duration: '8n', velocity: 0.76 },
  { step: at(7, 4), notes: 'E5', duration: '4n', velocity: 0.74 },
  { step: at(7, 6), notes: 'F#5', duration: '8n', velocity: 0.74 },
  { step: at(7, 7), notes: 'G5', duration: '8n', velocity: 0.78 },

  // Seção A' (8..15)
  { step: at(8, 0), notes: 'A5', duration: '4n', velocity: 0.86 },
  { step: at(8, 2), notes: 'F#5', duration: '8n', velocity: 0.78 },
  { step: at(8, 3), notes: 'A5', duration: '8n', velocity: 0.82 },
  { step: at(8, 4), notes: 'D6', duration: '4n', velocity: 0.9 },
  { step: at(8, 6), notes: 'C#6', duration: '8n', velocity: 0.82 },
  { step: at(8, 7), notes: 'B5', duration: '8n', velocity: 0.8 },

  { step: at(9, 0), notes: 'A#5', duration: '4n', velocity: 0.84 },
  { step: at(9, 2), notes: 'C#6', duration: '4n', velocity: 0.86 },
  { step: at(9, 4), notes: 'B5', duration: '4n.', velocity: 0.86 },
  { step: at(9, 7), notes: 'A5', duration: '8n', velocity: 0.76 },

  { step: at(10, 0), notes: 'F#5', duration: '8n', velocity: 0.76 },
  { step: at(10, 1), notes: 'A5', duration: '8n', velocity: 0.8 },
  { step: at(10, 2), notes: 'B5', duration: '4n', velocity: 0.84 },
  { step: at(10, 4), notes: 'A5', duration: '8n', velocity: 0.78 },
  { step: at(10, 5), notes: 'F#5', duration: '8n', velocity: 0.74 },
  { step: at(10, 6), notes: 'D5', duration: '4n', velocity: 0.74 },

  { step: at(11, 0), notes: 'B5', duration: '4n.', velocity: 0.86 },
  { step: at(11, 3), notes: 'A5', duration: '8n', velocity: 0.78 },
  { step: at(11, 4), notes: 'G5', duration: '8n', velocity: 0.76 },
  { step: at(11, 5), notes: 'F#5', duration: '8n', velocity: 0.74 },
  { step: at(11, 6), notes: 'D5', duration: '4n', velocity: 0.72 },

  { step: at(12, 0), notes: 'Bb5', duration: '4n.', velocity: 0.84 },
  { step: at(12, 3), notes: 'A5', duration: '8n', velocity: 0.78 },
  { step: at(12, 4), notes: 'G5', duration: '4n', velocity: 0.76 },
  { step: at(12, 6), notes: 'E5', duration: '4n', velocity: 0.72 },

  { step: at(13, 0), notes: 'F#5', duration: '4n', velocity: 0.8 },
  { step: at(13, 2), notes: 'A5', duration: '4n', velocity: 0.84 },
  { step: at(13, 4), notes: 'B5', duration: '8n', velocity: 0.82 },
  { step: at(13, 5), notes: 'A5', duration: '8n', velocity: 0.78 },
  { step: at(13, 6), notes: 'F#5', duration: '4n', velocity: 0.74 },

  { step: at(14, 0), notes: 'G5', duration: '8n', velocity: 0.8 },
  { step: at(14, 1), notes: 'B5', duration: '8n', velocity: 0.84 },
  { step: at(14, 2), notes: 'A5', duration: '8n', velocity: 0.8 },
  { step: at(14, 3), notes: 'G5', duration: '8n', velocity: 0.76 },
  { step: at(14, 4), notes: 'E5', duration: '4n', velocity: 0.74 },
  { step: at(14, 6), notes: 'C#5', duration: '4n', velocity: 0.74 },

  { step: at(15, 0), notes: 'D5', duration: '2n.', velocity: 0.84 },

  // Seção B — Ponte Luminosa (16..23)
  { step: at(16, 0), notes: 'D6', duration: '4n', velocity: 0.88 },
  { step: at(16, 2), notes: 'B5', duration: '8n', velocity: 0.8 },
  { step: at(16, 3), notes: 'G5', duration: '8n', velocity: 0.76 },
  { step: at(16, 4), notes: 'B5', duration: '4n.', velocity: 0.84 },
  { step: at(16, 7), notes: 'A5', duration: '8n', velocity: 0.76 },

  { step: at(17, 0), notes: 'C#6', duration: '4n', velocity: 0.86 },
  { step: at(17, 2), notes: 'A5', duration: '8n', velocity: 0.78 },
  { step: at(17, 3), notes: 'E5', duration: '8n', velocity: 0.74 },
  { step: at(17, 4), notes: 'A5', duration: '4n', velocity: 0.82 },
  { step: at(17, 6), notes: 'G5', duration: '4n', velocity: 0.76 },

  { step: at(18, 0), notes: 'A5', duration: '8n', velocity: 0.78 },
  { step: at(18, 1), notes: 'B5', duration: '8n', velocity: 0.82 },
  { step: at(18, 2), notes: 'C#6', duration: '4n', velocity: 0.88 },
  { step: at(18, 4), notes: 'A5', duration: '8n', velocity: 0.8 },
  { step: at(18, 5), notes: 'F#5', duration: '8n', velocity: 0.74 },
  { step: at(18, 6), notes: 'E5', duration: '4n', velocity: 0.74 },

  { step: at(19, 0), notes: 'F#5', duration: '4n', velocity: 0.78 },
  { step: at(19, 2), notes: 'B5', duration: '4n', velocity: 0.86 },
  { step: at(19, 4), notes: 'A5', duration: '8n', velocity: 0.8 },
  { step: at(19, 5), notes: 'F#5', duration: '8n', velocity: 0.76 },
  { step: at(19, 6), notes: 'D5', duration: '4n', velocity: 0.74 },

  { step: at(20, 0), notes: 'E5', duration: '8n', velocity: 0.76 },
  { step: at(20, 1), notes: 'G5', duration: '8n', velocity: 0.8 },
  { step: at(20, 2), notes: 'B5', duration: '4n', velocity: 0.86 },
  { step: at(20, 4), notes: 'A5', duration: '8n', velocity: 0.8 },
  { step: at(20, 5), notes: 'G5', duration: '8n', velocity: 0.76 },
  { step: at(20, 6), notes: 'E5', duration: '4n', velocity: 0.74 },

  { step: at(21, 0), notes: 'F#5', duration: '8n', velocity: 0.78 },
  { step: at(21, 1), notes: 'A5', duration: '8n', velocity: 0.82 },
  { step: at(21, 2), notes: 'C#6', duration: '4n', velocity: 0.86 },
  { step: at(21, 4), notes: 'B5', duration: '8n', velocity: 0.84 },
  { step: at(21, 5), notes: 'D6', duration: '8n', velocity: 0.88 },
  { step: at(21, 6), notes: 'B5', duration: '4n', velocity: 0.82 },

  { step: at(22, 0), notes: 'D6', duration: '4n.', velocity: 0.9 },
  { step: at(22, 3), notes: 'C#6', duration: '8n', velocity: 0.84 },
  { step: at(22, 4), notes: 'B5', duration: '4n', velocity: 0.82 },
  { step: at(22, 6), notes: 'G#5', duration: '4n', velocity: 0.78 },

  { step: at(23, 0), notes: 'A5', duration: '2n', velocity: 0.86 },
  { step: at(23, 4), notes: 'G5', duration: '8n', velocity: 0.78 },
  { step: at(23, 5), notes: 'E5', duration: '8n', velocity: 0.74 },
  { step: at(23, 6), notes: 'D5', duration: '8n', velocity: 0.72 },
  { step: at(23, 7), notes: 'E5', duration: '8n', velocity: 0.76 },
];

/** Camada 1B: pad quente sustentando os acordes. */
export const PAD_PART: readonly ScoreNote[] = HARMONY.map(({ bar, from, until, pad }) => ({
  step: at(bar, from),
  notes: pad,
  duration: until - from === 8 ? '2n.' : '4n.',
  velocity: 0.42,
}));

/** Baixo: colcheia do compasso, qual nota do acorde (tônica, quinta, passagem) e acento. */
const BASS_PATTERN: readonly (readonly [number, 0 | 1 | 2, Duration, number])[] = [
  [0, 0, '8n.', 0.86],
  [2, 1, '8n', 0.72],
  [3, 0, '8n', 0.76],
  [4, 0, '8n.', 0.82],
  [6, 2, '8n', 0.74],
  [7, 1, '16n', 0.62],
];

/** Camada 2A: baixo saltitante, com a colcheia sincopada antes do terceiro tempo. */
export const BASS_PART: readonly ScoreNote[] = HARMONY.flatMap(({ bar, from, until, bass }) =>
  BASS_PATTERN.filter(([eighth]) => eighth >= from && eighth < until).map(
    ([eighth, degree, duration, velocity]) => ({
      step: at(bar, eighth),
      notes: bass[degree] ?? bass[1] ?? 'D2',
      duration,
      velocity,
    }),
  ),
);

/** Camada 2B: arpejos em colcheias, em movimento contínuo e leve. */
export const ARP_PART: readonly ScoreNote[] = HARMONY.flatMap(({ bar, from, until, arp }) =>
  [0, 1, 2, 3, 2, 1, 3, 2].slice(from, until).map((degree, index) => ({
    step: at(bar, from + index),
    notes: arp[degree] ?? 'D4',
    duration: '16n' as const,
    velocity: index % 2 === 0 ? 0.56 : 0.4,
  })),
);

/** Camada 3A: bumbo alegre (tempos 1 e 3, com síncope leve nos compassos pares). */
export const KICK_PART: readonly DrumHit[] = Array.from({ length: MUSIC_BARS }, (_, bar) => {
  const hits: DrumHit[] = [
    { step: at(bar, 0), velocity: 0.86 },
    { step: at(bar, 4), velocity: 0.8 },
  ];
  if (bar % 2 === 1) {
    hits.push({ step: at(bar, 5), velocity: 0.54 });
  }
  if (bar === 7 || bar === 15 || bar === 23) {
    hits.push({ step: at(bar, 7), velocity: 0.66 });
  }
  return hits;
}).flat();

/** Camada 3B: caixa suave nos tempos 2 e 4 com viradas leves nas cadências. */
export const SNARE_PART: readonly DrumHit[] = Array.from({ length: MUSIC_BARS }, (_, bar) => {
  const hits: DrumHit[] = [
    { step: at(bar, 2), velocity: 0.52 },
    { step: at(bar, 6), velocity: 0.56 },
  ];
  if (bar === 7 || bar === 15 || bar === 23) {
    hits.push({ step: at(bar, 7), velocity: 0.42 });
  }
  return hits;
}).flat();

/** Camada 3C: chimbal leve em colcheias com acentuação natural. */
export const HIHAT_PART: readonly DrumHit[] = Array.from({ length: MUSIC_BARS }, (_, bar) =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((eighth) => ({
    step: at(bar, eighth),

    velocity: eighth % 2 === 0 ? 0.34 : 0.18,
  })),
).flat();

/** Camada 3D: contracanto lírico de flauta/cordas dialogando com a celesta. */
export const COUNTER_PART: readonly ScoreNote[] = [
  // Resposta nas respirações da Seção A
  { step: at(0, 4), notes: 'D5', duration: '4n', velocity: 0.54 },
  { step: at(1, 4), notes: 'C#5', duration: '4n', velocity: 0.52 },
  { step: at(2, 4), notes: 'D5', duration: '4n', velocity: 0.56 },
  { step: at(3, 2), notes: 'A4', duration: '8n', velocity: 0.58 },
  { step: at(3, 3), notes: 'B4', duration: '8n', velocity: 0.6 },
  { step: at(3, 4), notes: 'C#5', duration: '8n', velocity: 0.62 },
  { step: at(3, 5), notes: 'E5', duration: '8n', velocity: 0.64 },
  { step: at(3, 6), notes: 'F#5', duration: '4n', velocity: 0.66 },

  { step: at(4, 4), notes: 'D5', duration: '4n', velocity: 0.56 },
  { step: at(5, 4), notes: 'A4', duration: '4n', velocity: 0.54 },
  { step: at(6, 4), notes: 'B4', duration: '4n', velocity: 0.58 },
  { step: at(7, 2), notes: 'C#5', duration: '4n', velocity: 0.6 },
  { step: at(7, 4), notes: 'E5', duration: '4n', velocity: 0.64 },

  // Dobramento e contraponto caloroso em A'
  { step: at(8, 0), notes: 'F#5', duration: '2n', velocity: 0.6 },
  { step: at(8, 4), notes: 'A5', duration: '2n', velocity: 0.64 },
  { step: at(9, 0), notes: 'F#5', duration: '2n', velocity: 0.6 },
  { step: at(9, 4), notes: 'F#5', duration: '2n', velocity: 0.58 },
  { step: at(10, 0), notes: 'D5', duration: '2n', velocity: 0.56 },
  { step: at(10, 4), notes: 'C5', duration: '2n', velocity: 0.58 },
  { step: at(11, 0), notes: 'G5', duration: '2n', velocity: 0.64 },
  { step: at(11, 4), notes: 'D5', duration: '2n', velocity: 0.56 },
  { step: at(12, 0), notes: 'G5', duration: '2n', velocity: 0.62 },
  { step: at(12, 4), notes: 'D5', duration: '2n', velocity: 0.56 },
  { step: at(13, 0), notes: 'D5', duration: '2n', velocity: 0.58 },
  { step: at(13, 4), notes: 'D#5', duration: '2n', velocity: 0.62 },
  { step: at(14, 0), notes: 'E5', duration: '2n', velocity: 0.6 },
  { step: at(14, 4), notes: 'G5', duration: '2n', velocity: 0.62 },
  { step: at(15, 2), notes: 'F#5', duration: '8n', velocity: 0.64 },
  { step: at(15, 3), notes: 'A5', duration: '8n', velocity: 0.68 },
  { step: at(15, 4), notes: 'D6', duration: '4n', velocity: 0.7 },
  { step: at(15, 6), notes: 'A5', duration: '4n', velocity: 0.62 },

  // Canto expansivo na Ponte B (16..23)
  { step: at(16, 0), notes: 'B5', duration: '2n', velocity: 0.66 },
  { step: at(16, 4), notes: 'G5', duration: '2n', velocity: 0.6 },
  { step: at(17, 0), notes: 'A5', duration: '2n', velocity: 0.64 },
  { step: at(17, 4), notes: 'E5', duration: '2n', velocity: 0.58 },
  { step: at(18, 0), notes: 'F#5', duration: '2n', velocity: 0.62 },
  { step: at(18, 4), notes: 'C#5', duration: '2n', velocity: 0.56 },
  { step: at(19, 0), notes: 'D5', duration: '2n', velocity: 0.6 },
  { step: at(19, 4), notes: 'F#5', duration: '2n', velocity: 0.62 },
  { step: at(20, 0), notes: 'G5', duration: '2n', velocity: 0.64 },
  { step: at(20, 4), notes: 'E5', duration: '2n', velocity: 0.6 },
  { step: at(21, 0), notes: 'A5', duration: '2n', velocity: 0.68 },
  { step: at(21, 4), notes: 'B5', duration: '2n', velocity: 0.7 },
  { step: at(22, 0), notes: 'B5', duration: '2n', velocity: 0.72 },
  { step: at(22, 4), notes: 'E5', duration: '2n', velocity: 0.66 },
  { step: at(23, 0), notes: 'E5', duration: '2n', velocity: 0.68 },
  { step: at(23, 4), notes: 'C#5', duration: '2n', velocity: 0.62 },
];

/** Camada 4A: metais quentes, em ataques curtos na praça e mais largos na ponte. */
export const BRASS_PART: readonly ScoreNote[] = HARMONY.flatMap(({ bar, from, until, brass }) => {
  const bridge = bar >= 16;
  const hits: readonly ScoreNote[] = [
    {
      step: at(bar, 0),
      notes: brass,
      duration: bridge ? '4n.' : '4n',
      velocity: bridge ? 0.62 : 0.56,
    },
    { step: at(bar, bridge ? 5 : 6), notes: brass, duration: '8n', velocity: bridge ? 0.54 : 0.48 },
  ];
  return hits.filter(
    ({ step }) =>
      brass.length > 0 && step >= at(bar, from) && step < at(bar, from) + (until - from) * 2,
  );
});

/** Camada 4B: sinos nos pontos luminosos da forma. */
export const BELLS_PART: readonly ScoreNote[] = HARMONY.filter(({ bell }) => bell).map(
  ({ bar, from, bell }) => ({ step: at(bar, from), notes: bell, duration: '4n', velocity: 0.52 }),
);
