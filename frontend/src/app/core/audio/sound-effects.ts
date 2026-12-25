/** Nota individual de um efeito sonoro, em segundos desde o disparo. */
export interface EffectNote {
  readonly at: number;
  readonly duration: number;
  readonly notes: string | readonly string[];
  readonly velocity: number;
  readonly voice: 'lead' | 'warm' | 'bass';
}

/** Intervalo mínimo entre chimes de avanço de fase no Hero, em ms. */
export const PHASE_COOLDOWN_MS = 1500;

/** Limite de frequência das moedas no slider (até 100%), em ms. */
export const COIN_COOLDOWN_MS = 65;

/** Limite de frequência da minifanfarra secreta acima de 100%, em ms. */
export const OVERKILL_COOLDOWN_MS = 450;

/** Duração da fanfarra de `level-up` antes de a música voltar ao normal, em segundos. */
export const LEVEL_UP_DURATION_SECONDS = 2.35;

/**
 * Escala pentatônica de Ré Maior (D, E, F#, A, B) em três oitavas, usada para o slider de
 * moedinhas e variações melódicas de clique. Assim todo efeito soa afinado com a trilha.
 */
export const COIN_SCALE_NOTES: readonly string[] = [
  'D4',
  'E4',
  'F#4',
  'A4',
  'B4',
  'D5',
  'E5',
  'F#5',
  'A5',
  'B5',
  'D6',
  'E6',
  'F#6',
  'A6',
  'B6',
  'D7',
];

/** Pares de intervalo ascendente na escala de Ré Maior para dar vida aos cliques de interface. */
export const CLICK_VARIATIONS: readonly (readonly [string, string])[] = [
  ['D5', 'A5'],
  ['E5', 'B5'],
  ['F#5', 'D6'],
  ['A5', 'D6'],
  ['F#5', 'A5'],
];

/** Devolve o par de notas da moedinha (nota principal + quinta/quarta na escala) para `0..100`. */
export function coinPairForPercent(percent: number): readonly [string, string] {
  const clamped = Math.min(Math.max(percent, 0), 100);
  const maxBase = COIN_SCALE_NOTES.length - 4;
  const index = Math.round((clamped / 100) * maxBase);
  const first = COIN_SCALE_NOTES[index] ?? 'D5';
  const second = COIN_SCALE_NOTES[index + 3] ?? 'A5';
  return [first, second];
}

/** Devolve o passo melódico do clique conforme o contador cíclico. */
export function clickNotesForStep(step: number): readonly EffectNote[] {
  const index =
    ((step % CLICK_VARIATIONS.length) + CLICK_VARIATIONS.length) % CLICK_VARIATIONS.length;
  const [first, second] = CLICK_VARIATIONS[index] ?? ['D5', 'A5'];
  return [
    { at: 0, duration: 0.036, notes: first, velocity: 0.42, voice: 'lead' },
    { at: 0.03, duration: 0.06, notes: second, velocity: 0.38, voice: 'lead' },
  ];
}

/** PRESS START: acorde de ligar o console. */
export const POWER_ON_NOTES: readonly EffectNote[] = [
  { at: 0, duration: 0.72, notes: 'D3', velocity: 0.75, voice: 'bass' },
  { at: 0, duration: 0.22, notes: 'D5', velocity: 0.68, voice: 'lead' },
  { at: 0.045, duration: 0.24, notes: 'F#5', velocity: 0.72, voice: 'lead' },
  { at: 0.09, duration: 0.28, notes: 'A5', velocity: 0.76, voice: 'lead' },
  { at: 0.14, duration: 0.65, notes: ['D4', 'F#4', 'A4'], velocity: 0.56, voice: 'warm' },
  { at: 0.14, duration: 0.72, notes: ['D6', 'F#6'], velocity: 0.78, voice: 'lead' },
];

/** Chime de avanço de fase na história (1 → 2 e 2 → 3). */
export const PHASE_NOTES: readonly EffectNote[] = [
  { at: 0, duration: 0.12, notes: 'A4', velocity: 0.7, voice: 'lead' },
  { at: 0.075, duration: 0.14, notes: 'D5', velocity: 0.77, voice: 'lead' },
  { at: 0.15, duration: 0.16, notes: 'F#5', velocity: 0.82, voice: 'lead' },
  { at: 0.225, duration: 0.36, notes: 'A5', velocity: 0.89, voice: 'lead' },
  { at: 0.225, duration: 0.38, notes: ['D4', 'F#4'], velocity: 0.54, voice: 'warm' },
];

/** Inspeção de produto / abertura de caixa de diálogo RPG. */
export const INSPECT_NOTES: readonly EffectNote[] = [
  { at: 0, duration: 0.055, notes: 'F#5', velocity: 0.85, voice: 'lead' },
  { at: 0.048, duration: 0.065, notes: 'A5', velocity: 0.9, voice: 'lead' },
  { at: 0.098, duration: 0.16, notes: 'D6', velocity: 0.95, voice: 'lead' },
];

/** Modo "Tô sem dinheiro": descida cômica de RPG + moedinha solitária no fim. */
export const BROKE_NOTES: readonly EffectNote[] = [
  { at: 0, duration: 0.1, notes: 'A4', velocity: 0.9, voice: 'warm' },
  { at: 0.095, duration: 0.1, notes: 'G#4', velocity: 0.84, voice: 'warm' },
  { at: 0.19, duration: 0.1, notes: 'G4', velocity: 0.78, voice: 'warm' },
  { at: 0.285, duration: 0.2, notes: 'F#4', velocity: 0.75, voice: 'warm' },
  { at: 0, duration: 0.18, notes: 'B2', velocity: 0.83, voice: 'bass' },
  { at: 0.22, duration: 0.26, notes: 'A2', velocity: 0.78, voice: 'bass' },
  { at: 0.42, duration: 0.14, notes: 'D5', velocity: 0.72, voice: 'lead' },
];

/** Moeda dupla brilhante B5 → E6 em FMSynth + confirmação harmônica em Ré Maior. */
export const ADD_TO_BAG_NOTES: readonly EffectNote[] = [
  { at: 0, duration: 0.075, notes: 'B5', velocity: 0.93, voice: 'lead' },
  { at: 0.072, duration: 0.26, notes: 'E6', velocity: 1, voice: 'lead' },
  { at: 0.13, duration: 0.26, notes: ['D5', 'F#5', 'A5'], velocity: 0.5, voice: 'warm' },
];

/** Som curto descendente de voltar / fechar / remover. */
export const BACK_NOTES: readonly EffectNote[] = [
  { at: 0, duration: 0.05, notes: 'A5', velocity: 0.85, voice: 'warm' },
  { at: 0.045, duration: 0.055, notes: 'F#5', velocity: 0.78, voice: 'warm' },
  { at: 0.095, duration: 0.09, notes: 'D5', velocity: 0.71, voice: 'warm' },
];

/** Chime sutil ao escolher Recado Comum (+R$ 1). */
export const MESSAGE_COMMON_NOTES: readonly EffectNote[] = [
  { at: 0, duration: 0.08, notes: 'D5', velocity: 0.83, voice: 'lead' },
  { at: 0.07, duration: 0.09, notes: 'F#5', velocity: 0.88, voice: 'lead' },
  { at: 0.14, duration: 0.18, notes: 'A5', velocity: 0.93, voice: 'lead' },
];

/** Arpejo mágico crescente ao escolher Recado Imortal Dourado ou Lendário. */
export const MESSAGE_IMMORTAL_NOTES: readonly EffectNote[] = [
  { at: 0, duration: 0.09, notes: 'D5', velocity: 0.58, voice: 'lead' },
  { at: 0.06, duration: 0.1, notes: 'F#5', velocity: 0.62, voice: 'lead' },
  { at: 0.12, duration: 0.11, notes: 'A5', velocity: 0.66, voice: 'lead' },
  { at: 0.18, duration: 0.12, notes: 'C#6', velocity: 0.7, voice: 'lead' },
  { at: 0.24, duration: 0.14, notes: 'D6', velocity: 0.74, voice: 'lead' },
  { at: 0.3, duration: 0.36, notes: 'F#6', velocity: 0.78, voice: 'lead' },
  { at: 0.24, duration: 0.4, notes: ['D4', 'F#4', 'A4'], velocity: 0.52, voice: 'warm' },
];

/** Minifanfarra secreta acima de 100%. */
export const OVERKILL_NOTES: readonly EffectNote[] = [
  { at: 0, duration: 0.35, notes: 'D3', velocity: 0.72, voice: 'bass' },
  { at: 0, duration: 0.08, notes: 'F#5', velocity: 0.64, voice: 'lead' },
  { at: 0.055, duration: 0.08, notes: 'A5', velocity: 0.68, voice: 'lead' },
  { at: 0.11, duration: 0.09, notes: 'D6', velocity: 0.72, voice: 'lead' },
  { at: 0.165, duration: 0.09, notes: 'E6', velocity: 0.76, voice: 'lead' },
  { at: 0.22, duration: 0.1, notes: 'F#6', velocity: 0.8, voice: 'lead' },
  { at: 0.28, duration: 0.32, notes: 'A6', velocity: 0.84, voice: 'lead' },
  { at: 0.28, duration: 0.34, notes: ['D5', 'F#5', 'A5'], velocity: 0.56, voice: 'warm' },
];

/** Fanfarra polifônica completa de pagamento confirmado. */
export const LEVEL_UP_NOTES: readonly EffectNote[] = [
  // Melodia principal (pergunta brilhante, subida triunfante e coroação)
  { at: 0, duration: 0.11, notes: 'D5', velocity: 0.65, voice: 'lead' },
  { at: 0.11, duration: 0.11, notes: 'E5', velocity: 0.67, voice: 'lead' },
  { at: 0.22, duration: 0.12, notes: 'F#5', velocity: 0.69, voice: 'lead' },
  { at: 0.34, duration: 0.32, notes: 'A5', velocity: 0.74, voice: 'lead' },
  { at: 0.7, duration: 0.11, notes: 'G5', velocity: 0.67, voice: 'lead' },
  { at: 0.81, duration: 0.11, notes: 'F#5', velocity: 0.67, voice: 'lead' },
  { at: 0.92, duration: 0.22, notes: 'B5', velocity: 0.72, voice: 'lead' },
  { at: 1.16, duration: 0.11, notes: 'A5', velocity: 0.71, voice: 'lead' },
  { at: 1.28, duration: 0.12, notes: 'C#6', velocity: 0.74, voice: 'lead' },
  { at: 1.42, duration: 0.9, notes: ['D6', 'F#6'], velocity: 0.77, voice: 'lead' },

  // Harmonia polifônica em terças e acordes quentes
  { at: 0.34, duration: 0.32, notes: ['D4', 'F#4'], velocity: 0.48, voice: 'warm' },
  { at: 0.92, duration: 0.22, notes: ['D4', 'G4'], velocity: 0.48, voice: 'warm' },
  { at: 1.16, duration: 0.24, notes: ['E4', 'A4'], velocity: 0.5, voice: 'warm' },
  { at: 1.42, duration: 0.92, notes: ['D4', 'F#4', 'A4', 'D5'], velocity: 0.57, voice: 'warm' },

  // Baixo orquestral de apoio
  { at: 0, duration: 0.3, notes: 'D3', velocity: 0.62, voice: 'bass' },
  { at: 0.34, duration: 0.32, notes: 'A2', velocity: 0.64, voice: 'bass' },
  { at: 0.7, duration: 0.2, notes: 'G2', velocity: 0.62, voice: 'bass' },
  { at: 0.92, duration: 0.22, notes: 'G2', velocity: 0.65, voice: 'bass' },
  { at: 1.16, duration: 0.24, notes: 'A2', velocity: 0.67, voice: 'bass' },
  { at: 1.42, duration: 0.92, notes: 'D3', velocity: 0.72, voice: 'bass' },
];
