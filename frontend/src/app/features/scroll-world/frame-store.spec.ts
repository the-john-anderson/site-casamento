import { loadOrder } from './frame-math';
import { type Drawable, FrameStore } from './frame-store';

const FRAMES = 72;

describe('FrameStore', () => {
  let inFlight = 0;
  let peak = 0;
  let requested: number[] = [];
  let alive: Set<number>;
  let hold: Promise<void> = Promise.resolve();

  /** Cada blob guarda o próprio índice, para o decodificador falso saber qual é. */
  async function decode(blob: Blob): Promise<Drawable> {
    const index = Number(await blob.text());
    if (Number.isNaN(index)) {
      throw new Error('imagem corrompida');
    }
    alive.add(index);
    return {
      image: {} as ImageBitmap,
      width: 960,
      height: 540,
      release: () => alive.delete(index),
    };
  }

  function create(order = loadOrder(FRAMES), onReady = vi.fn()): FrameStore {
    return new FrameStore({ url: String, order, concurrency: 4, onReady, decode });
  }

  async function idle(): Promise<void> {
    for (let turn = 0; turn < 40; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  beforeEach(() => {
    inFlight = 0;
    peak = 0;
    requested = [];
    alive = new Set();
    hold = Promise.resolve();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requested.push(Number(url));
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await hold;
        inFlight -= 1;
        return new Response(url);
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('baixa tudo na ordem pedida, com poucos downloads ao mesmo tempo', async () => {
    const store = create();
    expect(requested).toEqual([]);
    store.resume();
    store.resume();
    await idle();
    expect(requested).toEqual(loadOrder(FRAMES));
    expect(peak).toBe(4);
  });

  it('mostra o vizinho mais próximo até o frame certo chegar', async () => {
    const onReady = vi.fn();
    const store = create([0, 16, 32], onReady);
    expect(store.pick(0)).toBeNull();
    store.resume();
    await idle();
    expect(onReady).toHaveBeenCalledTimes(3);
    expect(store.pick(16)?.index).toBe(16);
    expect(store.pick(19)?.index).toBe(16);
    expect(store.pick(60)?.index).toBe(32);
  });

  it('mantém poucos frames descompactados, sempre os vizinhos do atual', async () => {
    const store = create();
    store.resume();
    await idle();
    store.focus(40);
    await idle();
    expect(alive.size).toBeLessThanOrEqual(25);
    for (const near of [37, 38, 39, 40, 41, 42, 43]) {
      expect(store.pick(near)?.index).toBe(near);
    }
    expect(alive.has(0)).toBe(true);
    expect(alive.has(5)).toBe(false);
  });

  it('fora da tela para a fila e devolve a memória; ao voltar, continua', async () => {
    let release: () => void = () => undefined;
    hold = new Promise((resolve) => {
      release = resolve;
    });
    const store = create();
    store.resume();
    store.pause();
    release();
    await idle();
    expect(requested).toHaveLength(4);
    expect(alive.size).toBe(0);
    store.resume();
    await idle();
    expect(requested).toHaveLength(FRAMES);
    expect(alive.size).toBeGreaterThan(0);
  });

  it('ao destruir, cancela a rede e solta todos os frames', async () => {
    const store = create();
    store.resume();
    await idle();
    store.destroy();
    expect(alive.size).toBe(0);
    expect(store.pick(0)).toBeNull();
    const signal = vi.mocked(fetch).mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(true);
    const before = requested.length;
    store.resume();
    await idle();
    expect(requested).toHaveLength(before);
  });

  it('segue sem os frames que falham ou vêm corrompidos', async () => {
    vi.mocked(fetch)
      .mockRejectedValueOnce(new TypeError('sem rede'))
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response('não é imagem'));
    const store = create([0, 1, 2, 3]);
    store.resume();
    await idle();
    expect([...alive]).toEqual([3]);
    expect(store.pick(0)?.index).toBe(3);
  });
});
