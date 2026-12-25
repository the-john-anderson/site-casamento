import { type BaseContext } from 'tone/build/esm/core/context/BaseContext.js';

import { FakeAudioGraph } from '../../testing/fake-audio-graph';
import {
  createNoiseSource,
  createRoomImpulse,
  dbToGain,
  type Envelope,
  noteToHz,
  noteToMidi,
  NoiseVoice,
  VoiceBank,
  type VoicePatch,
} from './voices';

const PLUCK: Envelope = { attack: 0.01, decay: 0.3, sustain: 0, release: 0 };
const HELD: Envelope = { attack: 0.01, decay: 0.3, sustain: 0.5, release: 0.2 };
const FM: VoicePatch = {
  volumeDb: 0,
  wave: 'sine',
  envelope: HELD,
  fm: { ratio: 2, index: 1, envelope: PLUCK },
  vibratoCents: 5,
};

describe('notas e volume', () => {
  it('converte notas em altura, com sustenido e bemol', () => {
    expect(noteToMidi('A4')).toBe(69);
    expect(noteToMidi('Bb3')).toBe(noteToMidi('A#3'));
    expect(noteToHz('A4')).toBeCloseTo(440);
    expect(noteToHz('A5')).toBeCloseTo(880);
    expect(() => noteToMidi('H4')).toThrow();
  });

  it('converte decibéis em ganho', () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-20)).toBeCloseTo(0.1);
  });
});

describe('vozes', () => {
  let graph: FakeAudioGraph;
  let context: BaseContext;
  let output: GainNode;

  beforeEach(() => {
    graph = new FakeAudioGraph();
    context = graph as unknown as BaseContext;
    output = context.createGain();
  });

  it('não cria nenhum nó ao tocar: a orquestra nasce pronta', () => {
    const bank = new VoiceBank(context, 3, FM, output);
    const built = graph.nodesCreated;
    for (let index = 0; index < 50; index++) {
      bank.play([440, 660], index * 0.01, 0.1, 0.8);
    }
    expect(graph.nodesCreated).toBe(built);
  });

  it('toca notas simultâneas em vozes diferentes e termina cada uma em silêncio de verdade', () => {
    const bank = new VoiceBank(
      context,
      2,
      { volumeDb: 0, wave: 'triangle', envelope: HELD },
      output,
    );
    bank.play([440, 660], 1, 0.4, 0.5);

    const pitches = graph.oscillators.map(({ frequency }) => frequency.lastSet());
    expect(pitches).toEqual([440, 660]);
    const envelopes = graph.gains.filter(({ gain }) => gain.events.length > 0);
    expect(envelopes).toHaveLength(2);
    for (const { gain } of envelopes) {
      expect(gain.events.at(0)).toMatchObject({ type: 'cancel', time: 1 });
      expect(gain.events.at(1)).toMatchObject({ type: 'target', value: 0.5, time: 1 });
      expect(gain.events.at(-1)).toMatchObject({ type: 'set', value: 0 });
    }
  });

  it('desce o tom do bumbo e desliga os osciladores ao parar', () => {
    const kick: VoicePatch = {
      volumeDb: -6,
      wave: 'sine',
      envelope: PLUCK,
      drop: { ratio: 3, seconds: 0.05 },
    };
    const bank = new VoiceBank(context, 1, kick, output);
    bank.play([50], 2, 0, 1);
    expect(graph.oscillators[0]?.frequency.events).toMatchObject([
      { type: 'cancel', time: 2 },
      { type: 'set', value: 150, time: 2 },
      { type: 'ramp', value: 50, time: 2.05 },
    ]);

    bank.stop();
    new VoiceBank(context, 1, FM, output).stop();
    expect(graph.oscillators.every(({ stopped }) => stopped)).toBe(true);
  });

  it('abre o chiado da percussão só durante o toque, sobre uma fonte única', () => {
    const source = createNoiseSource(context);
    expect(source.loop).toBe(true);
    const snare = new NoiseVoice(
      context,
      source,
      { volumeDb: 0, filter: 'bandpass', frequency: 1800, q: 1, envelope: PLUCK },
      output,
    );
    const built = graph.nodesCreated;
    snare.play(1, 0.5);
    snare.play(2, 0.5);
    expect(graph.nodesCreated).toBe(built);
    expect(graph.gains.at(-1)?.gain.events.at(-1)).toMatchObject({ type: 'set', value: 0 });
    expect(() => {
      snare.stop();
    }).not.toThrow();
  });

  it('gera uma sala curta, estéreo, que decai até sumir', () => {
    const impulse = createRoomImpulse(context, 0.5);
    const left = impulse.getChannelData(0);
    const right = impulse.getChannelData(1);
    const energy = (data: Float32Array, from: number, to: number): number =>
      data.slice(from, to).reduce((sum, value) => sum + value * value, 0);
    expect(left).not.toEqual(right);
    expect(left[0]).toBe(0);
    expect(energy(left, 0, 1000)).toBeGreaterThan(energy(left, 3000, 4000) * 50);
  });
});
