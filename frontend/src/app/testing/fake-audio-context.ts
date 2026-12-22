/** Web Audio mínimo que registra o que foi agendado. */
export class FakeAudioParam {
  value = 0;
  readonly events: (readonly [string, number, number])[] = [];

  setValueAtTime(value: number, at: number): this {
    this.value = value;
    this.events.push(['set', value, at]);
    return this;
  }

  linearRampToValueAtTime(value: number, at: number): this {
    this.value = value;
    this.events.push(['linear', value, at]);
    return this;
  }

  exponentialRampToValueAtTime(value: number, at: number): this {
    this.events.push(['exponential', value, at]);
    return this;
  }

  cancelScheduledValues(): this {
    return this;
  }
}

class FakeNode {
  readonly connections: unknown[] = [];

  connect(target: unknown): void {
    this.connections.push(target);
  }

  disconnect(): void {
    this.connections.length = 0;
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeAudioParam();
}

export class FakeOscillator extends FakeNode {
  type = 'sine';
  readonly frequency = new FakeAudioParam();
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;

  start(at: number): void {
    this.startedAt = at;
  }

  stop(at: number): void {
    this.stoppedAt = at;
  }
}

export class FakeBufferSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  started = false;

  start(): void {
    this.started = true;
  }
}

export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = 'suspended';
  currentTime = 0;
  readonly destination = {};
  readonly oscillators: FakeOscillator[] = [];
  readonly sources: FakeBufferSource[] = [];
  readonly gains: FakeGain[] = [];

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  /** Frequência inicial de cada oscilador criado, em ordem. */
  frequencies(): number[] {
    return this.oscillators.map((oscillator) => oscillator.frequency.events[0]?.[1] ?? 0);
  }

  createGain(): FakeGain {
    const node = new FakeGain();
    this.gains.push(node);
    return node;
  }

  createDynamicsCompressor(): FakeNode {
    return new FakeNode();
  }

  createOscillator(): FakeOscillator {
    const node = new FakeOscillator();
    this.oscillators.push(node);
    return node;
  }

  createBufferSource(): FakeBufferSource {
    const node = new FakeBufferSource();
    this.sources.push(node);
    return node;
  }

  decodeAudioData(data: ArrayBuffer): Promise<object> {
    return Promise.resolve({ bytes: data.byteLength });
  }

  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.state = 'suspended';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
}
