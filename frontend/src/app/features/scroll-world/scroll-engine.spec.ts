import { ScrollEngine } from './scroll-engine';

class FakeObserver {
  static readonly byTarget = new Map<Element, FakeObserver>();
  disconnected = false;

  constructor(readonly notify: (entries: { isIntersecting: boolean }[]) => void) {}

  observe(target: Element): void {
    FakeObserver.byTarget.set(target, this);
  }

  disconnect(): void {
    this.disconnected = true;
  }
}

const STAGE = { width: 360, height: 600 };
const TRACK_HEIGHT = 2600;
const FRAMES = 72;

describe('ScrollEngine', () => {
  let callbacks: Map<number, FrameRequestCallback>;
  let time = 0;
  let scrolled = 0;
  const track = document.createElement('section');
  const stage = document.createElement('div');
  const canvas = document.createElement('canvas');
  const drawImage = vi.fn();
  const context = { drawImage, imageSmoothingEnabled: true };
  const onFrame = vi.fn<(frame: number) => void>();
  const frames = {
    resume: vi.fn(),
    pause: vi.fn(),
    destroy: vi.fn(),
    focus: vi.fn(),
    pick: vi.fn((index: number) => ({
      index,
      frame: { image: canvas, width: 960, height: 540, release: vi.fn() },
    })),
  };
  let engine: ScrollEngine;

  function runFrame(): void {
    time += 1000 / 60;
    const pending = [...callbacks.values()];
    callbacks.clear();
    for (const callback of pending) {
      callback(time);
    }
  }

  function runUntilIdle(): number {
    let count = 0;
    while (callbacks.size > 0 && count < 500) {
      runFrame();
      count += 1;
    }
    return count;
  }

  function show(isIntersecting: boolean): void {
    FakeObserver.byTarget.get(track)?.notify([{ isIntersecting }]);
  }

  function scrollTo(value: number): void {
    scrolled = value;
    window.dispatchEvent(new Event('scroll'));
  }

  beforeEach(() => {
    callbacks = new Map();
    time = 0;
    scrolled = 0;
    let id = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      id += 1;
      callbacks.set(id, callback);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (request: number) => callbacks.delete(request));
    vi.stubGlobal('ResizeObserver', FakeObserver);
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    vi.stubGlobal('devicePixelRatio', 3);
    vi.spyOn(canvas, 'getContext').mockReturnValue(context as unknown as null);
    vi.spyOn(track, 'getBoundingClientRect').mockImplementation(
      () => ({ top: -scrolled }) as DOMRect,
    );
    vi.spyOn(track, 'offsetHeight', 'get').mockReturnValue(TRACK_HEIGHT);
    vi.spyOn(stage, 'offsetHeight', 'get').mockReturnValue(STAGE.height);
    vi.spyOn(stage, 'clientHeight', 'get').mockReturnValue(STAGE.height);
    vi.spyOn(stage, 'clientWidth', 'get').mockReturnValue(STAGE.width);
    engine = new ScrollEngine({ track, stage, canvas, frameCount: FRAMES, frames, onFrame });
    FakeObserver.byTarget.get(stage)?.notify([]);
  });

  afterEach(() => {
    engine.destroy();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('limita a densidade a 2 e desenha sem suavização', () => {
    expect([canvas.width, canvas.height]).toEqual([720, 1200]);
    expect(context.imageSmoothingEnabled).toBe(false);
    expect(canvas.dataset['frame']).toBe('0');
  });

  it('só pede quadros na tela e para sozinho quando assenta', () => {
    scrollTo(100);
    expect(callbacks.size).toBe(0);
    show(true);
    runUntilIdle();
    expect(callbacks.size).toBe(0);
    scrollTo(1000);
    const count = runUntilIdle();
    expect(count).toBeGreaterThan(5);
    expect(count).toBeLessThan(60);
    expect(onFrame.mock.lastCall?.[0]).toBeCloseTo((0.5 / 0.86) * (FRAMES - 1));
  });

  it('passa pelos frames do meio em vez de pular', () => {
    show(true);
    runUntilIdle();
    drawImage.mockClear();
    scrollTo(TRACK_HEIGHT);
    runUntilIdle();
    expect(drawImage.mock.calls.length).toBeGreaterThan(15);
    expect(canvas.dataset['frame']).toBe('71');
  });

  it('não redesenha o mesmo frame', () => {
    show(true);
    runUntilIdle();
    drawImage.mockClear();
    engine.wake();
    runUntilIdle();
    expect(drawImage).not.toHaveBeenCalled();
  });

  it('fora da tela cancela o quadro pendente, pausa os frames e volta no lugar certo', () => {
    show(true);
    runUntilIdle();
    scrollTo(1000);
    show(false);
    expect(callbacks.size).toBe(0);
    expect(frames.pause).toHaveBeenCalled();
    scrollTo(TRACK_HEIGHT);
    show(true);
    expect(runUntilIdle()).toBe(1);
    expect(onFrame.mock.lastCall?.[0]).toBe(FRAMES - 1);
  });

  it('ao mudar de tamanho sem frame pronto, devolve a vez para a imagem estática', () => {
    frames.pick.mockReturnValueOnce(null as never);
    vi.stubGlobal('devicePixelRatio', 1);
    FakeObserver.byTarget.get(stage)?.notify([]);
    expect(canvas.width).toBe(360);
    expect(canvas.dataset['frame']).toBeUndefined();
  });

  it('ao destruir, solta canvas, observadores e escuta de rolagem', () => {
    show(true);
    engine.destroy();
    expect(callbacks.size).toBe(0);
    expect(frames.destroy).toHaveBeenCalled();
    expect(canvas.width).toBe(0);
    expect(FakeObserver.byTarget.get(track)?.disconnected).toBe(true);
    expect(FakeObserver.byTarget.get(stage)?.disconnected).toBe(true);
    scrollTo(500);
    expect(callbacks.size).toBe(0);
  });
});
