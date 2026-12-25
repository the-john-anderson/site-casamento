import { type BaseContext } from 'tone/build/esm/core/context/BaseContext.js';
import { connect, type InputNode } from 'tone/build/esm/core/context/ToneAudioNode.js';

/**
 * Vozes da orquestra. Os instrumentos do Tone.js criam osciladores novos a cada nota; aqui cada voz
 * nasce com os osciladores ligados e a nota só desenha envelopes. Assim um clique não cria nenhum
 * AudioNode, dois cliques no mesmo instante não brigam, e a trilha cheia cabe num celular modesto.
 */

/** Tempos em segundos: `attack`, `decay` e `release` são quanto a curva leva para assentar (95%). */
export interface Envelope {
  readonly attack: number;
  readonly decay: number;
  readonly sustain: number;
  readonly release: number;
}

export interface VoicePatch {
  readonly volumeDb: number;
  readonly wave: 'sine' | 'triangle' | 'sawtooth';
  readonly envelope: Envelope;
  /** Modulação em frequência: é o que dá brilho de sino, celesta ou metal ao ataque. */
  readonly fm?: { readonly ratio: number; readonly index: number; readonly envelope: Envelope };
  readonly vibratoCents?: number;
  /** Bumbo: a nota começa `ratio` vezes mais aguda e cai em `seconds`. */
  readonly drop?: { readonly ratio: number; readonly seconds: number };
}

export interface NoisePatch {
  readonly volumeDb: number;
  readonly filter: BiquadFilterType;
  readonly frequency: number;
  readonly q: number;
  readonly envelope: Envelope;
}

const VIBRATO_HZ = 5.2;
const SEMITONES: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Número MIDI de uma nota como `C#5` ou `Bb3` (o Lá 4 é 69). */
export function noteToMidi(note: string): number {
  const [, letter = '', accidental = '', octave = ''] = /^([A-G])([#b]?)(\d)$/.exec(note) ?? [];
  const base = SEMITONES[letter];
  if (base === undefined) {
    throw new Error(`Nota desconhecida: ${note}`);
  }
  const shift = accidental === '#' ? 1 : accidental === 'b' ? -1 : 0;
  return (Number(octave) + 1) * 12 + base + shift;
}

export function noteToHz(note: string): number {
  return 440 * 2 ** ((noteToMidi(note) - 69) / 12);
}

export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

/** Desenha a nota no parâmetro, partindo do valor em que ele estiver, e devolve quando ela some. */
function drawEnvelope(
  param: AudioParam,
  peak: number,
  { attack, decay, sustain, release }: Envelope,
  at: number,
  duration: number,
): number {
  param.cancelScheduledValues(at);
  param.setTargetAtTime(peak, at, attack / 3);
  param.setTargetAtTime(peak * sustain, at + attack, decay / 3);
  let end = at + attack + decay * 2.2;
  if (sustain > 0) {
    const off = at + Math.max(duration, attack);
    param.setTargetAtTime(0, off, release / 3);
    end = off + release * 2.2;
  }
  // A curva exponencial nunca chega a zero sozinha: aqui, a -57 dB, vira silêncio de verdade.
  param.setValueAtTime(0, end);
  return end;
}

class PitchedVoice {
  busyUntil = 0;
  private readonly carrier: OscillatorNode;
  private readonly amp: GainNode;
  private readonly modulator: OscillatorNode | null = null;
  private readonly depth: GainNode | null = null;
  private readonly peak: number;

  constructor(
    context: BaseContext,
    private readonly patch: VoicePatch,
    output: InputNode,
    vibrato: GainNode | null,
  ) {
    this.peak = dbToGain(patch.volumeDb);
    this.carrier = context.createOscillator();
    this.carrier.type = patch.wave;
    this.amp = context.createGain();
    this.amp.gain.value = 0;
    this.carrier.connect(this.amp);
    connect(this.amp, output);
    if (patch.fm) {
      this.modulator = context.createOscillator();
      this.depth = context.createGain();
      this.depth.gain.value = 0;
      this.modulator.connect(this.depth);
      this.depth.connect(this.carrier.frequency);
      this.modulator.start();
    }
    vibrato?.connect(this.carrier.detune);
    this.carrier.start();
  }

  play(hz: number, at: number, duration: number, velocity: number): void {
    const { fm, drop, envelope } = this.patch;
    const { frequency } = this.carrier;
    frequency.cancelScheduledValues(at);
    if (drop) {
      frequency.setValueAtTime(hz * drop.ratio, at);
      frequency.exponentialRampToValueAtTime(hz, at + drop.seconds);
    } else {
      frequency.setValueAtTime(hz, at);
    }
    if (fm && this.modulator && this.depth) {
      const modulatorHz = hz * fm.ratio;
      this.modulator.frequency.cancelScheduledValues(at);
      this.modulator.frequency.setValueAtTime(modulatorHz, at);
      // Nota forte também abre mais o timbre, como num instrumento de verdade.
      drawEnvelope(this.depth.gain, hz * fm.index * velocity, fm.envelope, at, duration);
    }
    this.busyUntil = drawEnvelope(this.amp.gain, this.peak * velocity, envelope, at, duration);
  }

  stop(): void {
    this.carrier.stop();
    this.modulator?.stop();
    this.amp.disconnect();
  }
}

/** Banco fixo de vozes iguais: cada nota usa a que estiver livre há mais tempo. */
export class VoiceBank {
  private readonly voices: readonly PitchedVoice[];
  private readonly vibrato: OscillatorNode | null = null;

  constructor(context: BaseContext, size: number, patch: VoicePatch, output: InputNode) {
    let vibratoDepth: GainNode | null = null;
    if (patch.vibratoCents) {
      this.vibrato = context.createOscillator();
      this.vibrato.frequency.value = VIBRATO_HZ;
      vibratoDepth = context.createGain();
      vibratoDepth.gain.value = patch.vibratoCents;
      this.vibrato.connect(vibratoDepth);
      this.vibrato.start();
    }
    this.voices = Array.from(
      { length: size },
      () => new PitchedVoice(context, patch, output, vibratoDepth),
    );
  }

  play(frequencies: readonly number[], at: number, duration: number, velocity: number): void {
    for (const hz of frequencies) {
      const voice = this.voices.reduce((free, next) =>
        next.busyUntil < free.busyUntil ? next : free,
      );
      voice.play(hz, at, duration, velocity);
    }
  }

  stop(): void {
    this.vibrato?.stop();
    for (const voice of this.voices) {
      voice.stop();
    }
  }
}

/** Percussão de ruído: um chiado contínuo filtrado, que só passa quando o envelope abre. */
export class NoiseVoice {
  private readonly gate: GainNode;
  private readonly peak: number;

  constructor(
    context: BaseContext,
    source: AudioNode,
    private readonly patch: NoisePatch,
    output: InputNode,
  ) {
    this.peak = dbToGain(patch.volumeDb);
    const filter = context.createBiquadFilter();
    filter.type = patch.filter;
    filter.frequency.value = patch.frequency;
    filter.Q.value = patch.q;
    this.gate = context.createGain();
    this.gate.gain.value = 0;
    source.connect(filter);
    filter.connect(this.gate);
    connect(this.gate, output);
  }

  play(at: number, velocity: number): void {
    drawEnvelope(this.gate.gain, this.peak * velocity, this.patch.envelope, at, 0);
  }

  stop(): void {
    this.gate.disconnect();
  }
}

/** Ruído repetível (gerador congruente simples): o mesmo som em toda visita e em toda medição. */
function randomNoise(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 31 - 1;
  };
}

/** Um segundo de ruído branco em laço, fonte de toda a percussão de chiado. */
export function createNoiseSource(context: BaseContext): AudioBufferSourceNode {
  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const data = buffer.getChannelData(0);
  const random = randomNoise(20_261);
  for (let index = 0; index < data.length; index++) {
    data[index] = random();
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.start();
  return source;
}

/** Resposta de impulso de uma sala pequena e quente: ruído que decai e vai perdendo o agudo. */
export function createRoomImpulse(context: BaseContext, seconds: number): AudioBuffer {
  const { sampleRate } = context;
  const preDelay = Math.round(sampleRate * 0.012);
  const length = Math.round(sampleRate * seconds) + preDelay;
  const buffer = context.createBuffer(2, length, sampleRate);
  for (const channel of [0, 1]) {
    const data = buffer.getChannelData(channel);
    const random = randomNoise(channel === 0 ? 1_247 : 90_511);
    let warm = 0;
    for (let index = preDelay; index < length; index++) {
      const progress = (index - preDelay) / (length - preDelay);
      warm += (0.55 - 0.42 * progress) * (random() - warm);
      data[index] = warm * Math.exp(-6 * progress);
    }
  }
  return buffer;
}
