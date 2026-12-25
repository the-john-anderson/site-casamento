interface ParamEvent {
  readonly type: 'cancel' | 'set' | 'target' | 'ramp';
  readonly time: number;
  readonly value?: number;
}

/** Dublê de `AudioParam` que anota a automação pedida, na ordem. */
class FakeParam {
  value = 0;
  readonly events: ParamEvent[] = [];

  cancelScheduledValues(time: number): void {
    this.events.push({ type: 'cancel', time });
  }

  setValueAtTime(value: number, time: number): void {
    this.events.push({ type: 'set', value, time });
  }

  setTargetAtTime(value: number, time: number): void {
    this.events.push({ type: 'target', value, time });
  }

  exponentialRampToValueAtTime(value: number, time: number): void {
    this.events.push({ type: 'ramp', value, time });
  }

  lastSet(): number | undefined {
    return this.events.findLast(({ type }) => type === 'set')?.value;
  }
}

class FakeNode {
  readonly gain = new FakeParam();
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  readonly Q = new FakeParam();
  readonly numberOfInputs = 1;
  readonly numberOfOutputs = 1;
  type = '';
  buffer: unknown = null;
  loop = false;
  stopped = false;

  connect(): void {
    // Grafo só anotado: quem testa olha os parâmetros.
  }

  disconnect(): void {
    // Idem.
  }

  start(): void {
    this.stopped = false;
  }

  stop(): void {
    this.stopped = true;
  }
}

/** Dublê do contexto de áudio que conta os nós criados e guarda osciladores e ganhos. */
export class FakeAudioGraph {
  readonly sampleRate = 8_000;
  nodesCreated = 0;
  readonly oscillators: FakeNode[] = [];
  readonly gains: FakeNode[] = [];

  createOscillator(): FakeNode {
    return this.create(this.oscillators);
  }

  createGain(): FakeNode {
    return this.create(this.gains);
  }

  createBiquadFilter(): FakeNode {
    return this.create();
  }

  createBufferSource(): FakeNode {
    return this.create();
  }

  createBuffer(channels: number, length: number): { getChannelData(index: number): Float32Array } {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData: (index) => data[index] ?? new Float32Array(length) };
  }

  private create(list?: FakeNode[]): FakeNode {
    this.nodesCreated++;
    const node = new FakeNode();
    list?.push(node);
    return node;
  }
}
