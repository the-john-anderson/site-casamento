import { type BaseContext } from 'tone/build/esm/core/context/BaseContext.js';
import { DummyContext } from 'tone/build/esm/core/context/DummyContext.js';

import {
  LAYER_RAMP_SECONDS,
  LEVEL_UP_DUCK_GAIN,
  LOOP_STEPS,
  MUSIC_BPM,
  SCENE_MIX,
  STEPS_PER_BAR,
} from './music-score';
import { createEngineOnContext } from './tone-engine';

interface RecordedParamEvent {
  readonly kind: 'cancel' | 'cancelAndHold' | 'set' | 'linear' | 'exp' | 'target';
  readonly time: number;
  readonly value?: number;
}

class SpyParam {
  value = 0;
  readonly events: RecordedParamEvent[] = [];

  cancelScheduledValues(time: number): this {
    this.events.push({ kind: 'cancel', time });
    return this;
  }

  setValueAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ kind: 'set', value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ kind: 'linear', value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ kind: 'exp', value, time });
    return this;
  }

  setTargetAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ kind: 'target', value, time });
    return this;
  }
}

class SpyParamWithHold extends SpyParam {
  cancelAndHoldAtTime(time: number): this {
    this.events.push({ kind: 'cancelAndHold', time });
    return this;
  }
}

let createParam: () => SpyParam = () => new SpyParam();

class SpyAudioNode {
  readonly gain = createParam();
  readonly frequency = createParam();
  readonly detune = createParam();
  readonly Q = createParam();
  readonly delayTime = createParam();
  readonly offset = createParam();
  readonly threshold = createParam();
  readonly knee = createParam();
  readonly ratio = createParam();
  readonly attack = createParam();
  readonly release = createParam();
  readonly numberOfInputs = 1;
  readonly numberOfOutputs = 1;
  type = '';
  buffer: unknown = null;
  loop = false;
  stopped = false;
  readonly connections = new Set<unknown>();
  disconnectCalls = 0;

  connect(destination: unknown): unknown {
    this.connections.add(destination);
    return destination;
  }

  disconnect(destination?: unknown): void {
    this.disconnectCalls += 1;
    if (destination === undefined) {
      this.connections.clear();
    } else {
      this.connections.delete(destination);
    }
  }

  start(): void {
    this.stopped = false;
  }

  stop(): void {
    this.stopped = true;
  }
}

class SpyTransport {
  PPQ = 192;
  readonly bpm = { value: 120 };
  state: 'started' | 'paused' | 'stopped' = 'stopped';
  callback: ((time: number) => void) | null = null;
  readonly starts: number[] = [];
  readonly pauses: number[] = [];
  stops = 0;
  cancels = 0;

  scheduleRepeat(callback: (time: number) => void): number {
    this.callback = callback;
    return 1;
  }

  start(time = 0): this {
    this.state = 'started';
    this.starts.push(time);
    return this;
  }

  pause(time = 0): this {
    this.state = 'paused';
    this.pauses.push(time);
    return this;
  }

  stop(): this {
    this.state = 'stopped';
    this.stops += 1;
    return this;
  }

  cancel(): this {
    this.cancels += 1;
    return this;
  }
}

class TestToneContext extends DummyContext {
  time = 1;
  contextState: AudioContextState = 'running';
  readonly fakeTransport = new SpyTransport();
  readonly fakeDestination = new SpyAudioNode();
  readonly gains: SpyAudioNode[] = [];
  readonly filters: SpyAudioNode[] = [];
  readonly constants: SpyAudioNode[] = [];
  readonly oscillators: SpyAudioNode[] = [];
  readonly convolvers: SpyAudioNode[] = [];
  readonly resumeSpy = vi.fn<() => Promise<void>>(() => {
    this.contextState = 'running';
    return Promise.resolve();
  });
  readonly suspendSpy = vi.fn<() => Promise<void>>(() => {
    this.contextState = 'suspended';
    return Promise.resolve();
  });

  override readonly isOffline: boolean;

  constructor(offline = false) {
    super();
    this.isOffline = offline;
  }

  override get sampleRate(): number {
    return 8_000;
  }

  override get currentTime(): number {
    return this.time;
  }

  override now(): number {
    return this.time + 0.05;
  }

  override immediate(): number {
    return this.time;
  }

  override get state(): AudioContextState {
    return this.contextState;
  }

  override get rawContext(): AudioContext {
    return {
      resume: this.resumeSpy,
      suspend: this.suspendSpy,
      state: this.contextState,
    } as unknown as AudioContext;
  }

  override get transport(): BaseContext['transport'] {
    return this.fakeTransport as unknown as BaseContext['transport'];
  }

  override get destination(): BaseContext['destination'] {
    return this.fakeDestination as unknown as BaseContext['destination'];
  }

  override createGain(): GainNode {
    const node = new SpyAudioNode();
    this.gains.push(node);
    return node as unknown as GainNode;
  }

  override createBiquadFilter(): BiquadFilterNode {
    const node = new SpyAudioNode();
    this.filters.push(node);
    return node as unknown as BiquadFilterNode;
  }

  override createOscillator(): OscillatorNode {
    const node = new SpyAudioNode();
    this.oscillators.push(node);
    return node as unknown as OscillatorNode;
  }

  override createBufferSource(): AudioBufferSourceNode {
    return new SpyAudioNode() as unknown as AudioBufferSourceNode;
  }

  override createConvolver(): ConvolverNode {
    const node = new SpyAudioNode();
    this.convolvers.push(node);
    return node as unknown as ConvolverNode;
  }

  override createDelay(): DelayNode {
    return new SpyAudioNode() as unknown as DelayNode;
  }

  override createChannelMerger(): ChannelMergerNode {
    return new SpyAudioNode() as unknown as ChannelMergerNode;
  }

  override createDynamicsCompressor(): DynamicsCompressorNode {
    return new SpyAudioNode() as unknown as DynamicsCompressorNode;
  }

  override createConstantSource(): ConstantSourceNode {
    const node = new SpyAudioNode();
    this.constants.push(node);
    return node as unknown as ConstantSourceNode;
  }

  override getConstant(): AudioBufferSourceNode {
    return new SpyAudioNode() as unknown as AudioBufferSourceNode;
  }

  override createBuffer(channels: number, length: number): AudioBuffer {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      getChannelData: (index: number) => data[index] ?? new Float32Array(length),
    } as unknown as AudioBuffer;
  }
}

/** Localiza os nós da mesa de som pelos valores iniciais únicos de `createEngineOnContext`. */
function mixerNodes(context: TestToneContext): {
  readonly master: SpyAudioNode;
  readonly sceneGain: SpyAudioNode;
  readonly duckGain: SpyAudioNode;
  readonly musicSwitch: SpyAudioNode;
  readonly effectsBus: SpyAudioNode;
  readonly layers: readonly [SpyAudioNode, SpyAudioNode, SpyAudioNode, SpyAudioNode];
  readonly musicFilterFreq: SpyParam;
} {
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
  const master = context.gains.find((node) => near(node.gain.value, 0.95));
  const sceneIndex = context.gains.findIndex((node) =>
    near(node.gain.value, SCENE_MIX.title.musicGain),
  );
  const sceneGain = context.gains[sceneIndex];
  const duckGain = context.gains[sceneIndex + 1];
  const musicSwitch = context.gains[sceneIndex + 2];
  const effectsBus = context.gains.find((node) => near(node.gain.value, 0.9));
  const reverbSendIndex = context.gains.findIndex((node) => near(node.gain.value, 0.22));
  const [warm, groove, band, party] = context.gains.slice(reverbSendIndex + 1, reverbSendIndex + 5);
  const musicFilterSignal = context.constants.find((node) =>
    near(node.offset.value, SCENE_MIX.title.filterHz),
  );
  if (
    !master ||
    !sceneGain ||
    !duckGain ||
    !musicSwitch ||
    !effectsBus ||
    !musicFilterSignal ||
    !warm ||
    !groove ||
    !band ||
    !party
  ) {
    throw new Error('Grafo da mesa de som não corresponde ao esperado.');
  }
  return {
    master,
    sceneGain,
    duckGain,
    musicSwitch,
    effectsBus,
    layers: [warm, groove, band, party],
    musicFilterFreq: musicFilterSignal.offset,
  };
}

describe('tone-engine (motor real sobre BaseContext dublado)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    createParam = () => new SpyParam();
    vi.stubGlobal('AudioParam', SpyParam);
    vi.stubGlobal('AudioNode', SpyAudioNode);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('monta as 4 camadas sincronizadas no Transport, carrega o reverb assíncrono e controla camadas por cena', () => {
    const context = new TestToneContext();
    const engine = createEngineOnContext(context);
    const { layers, sceneGain, musicFilterFreq } = mixerNodes(context);

    expect(context.fakeTransport.PPQ).toBe(4);
    expect(context.fakeTransport.bpm.value).toBe(MUSIC_BPM);
    expect(context.fakeTransport.callback).not.toBeNull();
    // No modo online o reverb carrega num setTimeout para não atrasar o acorde inicial.
    expect(context.convolvers[0]?.buffer).toBeNull();
    vi.advanceTimersByTime(0);
    expect(context.convolvers[0]?.buffer).not.toBeNull();

    // Na cena title entra só a camada 1; as outras 3 ficam desligadas fora do grafo.
    engine.startMusic('title');
    expect(context.fakeTransport.state).toBe('started');
    expect(layers.map((layer) => layer.connections.size > 0)).toEqual([true, false, false, false]);

    // Trocar para shop aguarda a virada de meio compasso (step múltiplo de 8).
    engine.setScene('shop');
    expect(layers[3].connections.size).toBe(0);
    for (let step = 0; step < STEPS_PER_BAR / 2 + 1; step += 1) {
      context.time += 0.12;
      context.fakeTransport.callback?.(context.time);
    }
    expect(layers.map((layer) => layer.connections.size > 0)).toEqual([true, true, true, true]);
    expect(sceneGain.gain.value).toBeCloseTo(SCENE_MIX.shop.musicGain);
    expect(musicFilterFreq.value).toBeCloseTo(SCENE_MIX.shop.filterHz);

    // Voltar para checkout aplica na hora (sem esperar meio compasso) com filtro fechado e volume baixo.
    engine.setScene('checkout');
    expect(sceneGain.gain.value).toBeCloseTo(SCENE_MIX.checkout.musicGain);
    expect(musicFilterFreq.value).toBeCloseTo(SCENE_MIX.checkout.filterHz);

    // Depois do tempo de rampa, as camadas mudas saem do grafo ao rodar playStep.
    context.time += LAYER_RAMP_SECONDS + 0.5;
    context.fakeTransport.callback?.(context.time);
    expect(layers.map((layer) => layer.connections.size > 0)).toEqual([true, false, false, false]);

    // Percorre o loop completo sem erro no modo calmo do checkout.
    for (let step = 0; step < LOOP_STEPS; step += 1) {
      context.time += 0.12;
      context.fakeTransport.callback?.(context.time);
    }
    engine.dispose();
  });

  it('carrega o reverb de forma síncrona no modo offline e usa rampTo quando cancelAndHoldAtTime existe', () => {
    createParam = () => new SpyParamWithHold();
    vi.stubGlobal('AudioParam', SpyParamWithHold);
    const context = new TestToneContext(true);
    const engine = createEngineOnContext(context);
    expect(context.convolvers[0]?.buffer).not.toBeNull();

    engine.startMusic('phase-2');
    expect(context.fakeTransport.starts).toEqual([0]);
    engine.setScene('phase-3');
    context.fakeTransport.callback?.(0.5);
    engine.dispose();
  });

  it('setMuted e setHidden pausam o Transport e suspendem o contexto; setMusicMuted mantém SFX audíveis', () => {
    const context = new TestToneContext();
    const engine = createEngineOnContext(context);
    const { master, musicSwitch, effectsBus } = mixerNodes(context);

    engine.startMusic('phase-2');
    expect(engine.state).toBe('running');

    // Desligar só a música: Transport pausa após o fade, mas efeitos continuam conectando e tocando.
    engine.setMusicMuted(true);
    expect(musicSwitch.gain.value).toBe(0);
    vi.advanceTimersByTime(250);
    expect(context.fakeTransport.state).toBe('paused');
    expect(context.suspendSpy).not.toHaveBeenCalled();

    engine.playNotes([{ voice: 'lead', notes: 'E6', at: 0, duration: 0.1, velocity: 0.7 }]);
    expect(effectsBus.connections.size).toBeGreaterThan(0);

    // Se o tempo do contexto não avançou quando o timer dispara, adia a desconexão dos efeitos.
    vi.advanceTimersByTime(1_500);
    expect(effectsBus.connections.size).toBeGreaterThan(0);
    context.time += 5;
    vi.advanceTimersByTime(5_000);
    expect(effectsBus.connections.size).toBe(0);

    // Mudo geral zera master, pausa e suspende o AudioContext.
    engine.setMuted(true);
    expect(master.gain.value).toBe(0);
    vi.advanceTimersByTime(300);
    expect(context.suspendSpy).toHaveBeenCalledTimes(1);
    expect(engine.state).toBe('suspended');

    // Enquanto mudo, playNotes é no-op.
    engine.playNotes([{ voice: 'warm', notes: ['C5', 'G5'], at: 0, duration: 0.2, velocity: 0.8 }]);
    expect(effectsBus.connections.size).toBe(0);

    // Desmutar acorda o contexto e restaura master.
    engine.setMuted(false);
    engine.setMusicMuted(false);
    expect(context.resumeSpy).toHaveBeenCalled();
    expect(master.gain.value).toBeGreaterThan(0);
    expect(context.fakeTransport.state).toBe('started');

    // Aba oculta suspende tudo e a volta retoma.
    engine.setHidden(true);
    expect(context.fakeTransport.state).toBe('paused');
    vi.advanceTimersByTime(300);
    expect(context.suspendSpy).toHaveBeenCalledTimes(2);
    engine.setHidden(false);
    expect(context.fakeTransport.state).toBe('started');
    engine.dispose();
  });

  it('duckMusic abaixa a música para LEVEL_UP_DUCK_GAIN, estica sem re-atacar e volta para 1', () => {
    const context = new TestToneContext();
    const engine = createEngineOnContext(context);
    const { duckGain } = mixerNodes(context);

    engine.startMusic('shop');
    context.time = 10;
    engine.duckMusic(2);
    expect(duckGain.gain.events).toContainEqual(
      expect.objectContaining({ kind: 'linear', value: LEVEL_UP_DUCK_GAIN }),
    );
    expect(duckGain.gain.events).toContainEqual(
      expect.objectContaining({ kind: 'set', value: LEVEL_UP_DUCK_GAIN, time: 12 }),
    );
    expect(duckGain.gain.events).toContainEqual(
      expect.objectContaining({ kind: 'linear', value: 1 }),
    );

    const eventsBeforeSecond = duckGain.gain.events.length;
    context.time = 11;
    engine.duckMusic(2);
    const added = duckGain.gain.events.slice(eventsBeforeSecond);
    expect(added).toContainEqual(
      expect.objectContaining({ kind: 'set', value: LEVEL_UP_DUCK_GAIN, time: 13 }),
    );
    engine.dispose();
  });

  it('dispose para todos os osciladores, cancela o Transport e ignora chamadas posteriores', () => {
    const context = new TestToneContext();
    const engine = createEngineOnContext(context);
    engine.startMusic('shop');
    engine.dispose();
    engine.dispose();

    expect(context.fakeTransport.stops).toBe(1);
    expect(context.fakeTransport.cancels).toBe(1);
    expect(context.oscillators.length).toBeGreaterThan(10);
    expect(context.oscillators.every(({ stopped }) => stopped)).toBe(true);
    expect(context.convolvers[0]?.disconnectCalls).toBeGreaterThanOrEqual(1);

    const startsBefore = context.fakeTransport.starts.length;
    engine.startMusic('title');
    engine.playNotes([{ voice: 'bass', notes: 'C3', at: 0, duration: 0.2, velocity: 0.8 }]);
    expect(context.fakeTransport.starts.length).toBe(startsBefore);
  });
});
