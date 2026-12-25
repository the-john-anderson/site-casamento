import { ScrollEngine } from './scroll-engine';
import { FakeObservers, stubCanvas } from './testing/fake-canvas';
import { type Moment, type SceneSize } from './world/scene';

const TRACK_TOP = 100;
const TRAVEL = 1000;

describe('ScrollEngine', () => {
  let observers: FakeObservers;
  let frames: FrameRequestCallback[];
  let now: number;
  let engine: ScrollEngine;
  let track: HTMLElement;
  let stage: HTMLElement;
  let canvas: HTMLCanvasElement;
  const paint = vi.fn<(context: unknown, size: SceneSize, moment: Moment) => void>();
  const measured = vi.fn(() => ({ top: TRACK_TOP - window.scrollY }) as DOMRect);
  const onProgress = vi.fn<(progress: number) => void>();

  function scrollTo(progress: number): void {
    vi.stubGlobal('scrollY', TRACK_TOP + progress * TRAVEL);
    window.dispatchEvent(new Event('scroll'));
  }

  /** Passa o tempo e roda os quadros pedidos até ali. Devolve quantos eram. */
  function frame(step = 16): number {
    vi.advanceTimersByTime(step);
    now += step;
    const due = frames.splice(0);
    for (const run of due) {
      run(now);
    }
    return due.length;
  }

  /** O próximo quadro de partículas espera num timer: nada roda até ele vencer. */
  const waiting = (): boolean => vi.getTimerCount() > 0;

  function hideTab(hidden: boolean): void {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
    document.dispatchEvent(new Event('visibilitychange'));
  }

  function lastMoment(): Moment | undefined {
    return paint.mock.lastCall?.[2];
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    frames = [];
    now = 1000;
    paint.mockClear();
    onProgress.mockClear();
    stubCanvas();
    observers = new FakeObservers();
    observers.install();
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
    vi.stubGlobal(
      'cancelAnimationFrame',
      vi.fn(() => {
        frames.length = 0;
      }),
    );
    vi.stubGlobal('scrollY', 0);
    vi.stubGlobal('scrollTo', vi.fn());

    track = document.createElement('section');
    stage = document.createElement('div');
    canvas = document.createElement('canvas');
    measured.mockClear();
    track.getBoundingClientRect = measured;
    Object.defineProperty(track, 'offsetHeight', { value: TRAVEL + 740, configurable: true });
    Object.defineProperty(stage, 'offsetHeight', { value: 740, configurable: true });
    Object.defineProperty(stage, 'clientHeight', { value: 740, configurable: true });
    Object.defineProperty(stage, 'clientWidth', { value: 360, configurable: true });
    engine = new ScrollEngine({
      track,
      stage,
      canvas,
      scene: { paint },
      lively: true,
      onProgress,
    });
  });

  afterEach(() => {
    engine.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function start(): void {
    observers.resized();
    observers.intersect(track, true);
    frame();
  }

  /** A história dobra de altura, como em um celular que gira. */
  function grow(): void {
    vi.mocked(window.scrollTo).mockImplementation((options) => {
      vi.stubGlobal('scrollY', (options as ScrollToOptions).top);
    });
    Object.defineProperty(track, 'offsetHeight', { value: 2 * TRAVEL + 740, configurable: true });
    observers.resized();
  }

  it('não lê layout antes de o observador avisar, e então pinta o começo', () => {
    expect(measured).not.toHaveBeenCalled();
    observers.resized();
    expect(canvas.height).toBeGreaterThan(canvas.width);
    expect(paint).toHaveBeenCalledOnce();
    expect(lastMoment()).toEqual({ progress: 0, seconds: 0, lively: true });
    expect(onProgress.mock.calls).toEqual([[0]]);
  });

  it('junta vários eventos de rolagem num quadro só, sem medir nada', () => {
    start();
    measured.mockClear();
    paint.mockClear();
    scrollTo(0.1);
    scrollTo(0.15);
    scrollTo(0.2);
    expect(frames).toHaveLength(1);
    frame();
    expect(paint).toHaveBeenCalledOnce();
    expect(lastMoment()?.progress).toBeCloseTo(0.2);
    expect(measured).not.toHaveBeenCalled();
  });

  it('com a página parada não pede mais quadros', () => {
    start();
    scrollTo(0.2);
    frame();
    expect(frames).toHaveLength(0);
    paint.mockClear();
    // Evento sem mudança de posição: um quadro, nenhum desenho.
    scrollTo(0.2);
    frame();
    expect(paint).not.toHaveBeenCalled();
    expect(frames).toHaveLength(0);
  });

  it('mantém as partículas a 30 quadros por segundo enquanto existem', () => {
    start();
    scrollTo(0.55);
    frame();
    paint.mockClear();
    onProgress.mockClear();
    let woken = 0;
    for (let count = 0; count < 60; count += 1) {
      woken += frame(16.7);
    }
    // Acorda só para desenhar: 30 vezes por segundo em tela de 60 Hz.
    expect([paint.mock.calls.length, woken]).toEqual([30, 30]);
    expect(onProgress).not.toHaveBeenCalled();
    scrollTo(0.72);
    frame();
    expect([frames.length, waiting()]).toEqual([0, false]);
  });

  it('pausada, para as partículas mas segue a rolagem com o relógio parado', () => {
    start();
    scrollTo(0.55);
    frame();
    engine.setPaused(true);
    frame();
    expect([frames.length, waiting()]).toEqual([0, false]);
    const { seconds } = lastMoment() ?? {};
    scrollTo(0.56);
    frame();
    expect(lastMoment()?.progress).toBeCloseTo(0.56);
    expect(lastMoment()?.seconds).toBe(seconds);

    engine.setPaused(false);
    frame();
    expect(waiting()).toBe(true);
  });

  it('se o celular gira no meio da história, continua na mesma cena', () => {
    start();
    scrollTo(0.5);
    frame();
    onProgress.mockClear();
    grow();
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({
      top: TRACK_TOP + TRAVEL,
      behavior: 'instant',
    });
    frame();
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('se o navegador move a página junto com o giro, vale a cena de antes', () => {
    start();
    scrollTo(0.5);
    frame();
    onProgress.mockClear();
    paint.mockClear();
    // Ordem do navegador dentro de um quadro: tamanho, rolagem, animação e, no fim, as medidas.
    vi.stubGlobal('innerWidth', 844);
    window.dispatchEvent(new Event('resize'));
    scrollTo(0.39);
    frame();
    expect(paint).not.toHaveBeenCalled();
    grow();
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({
      top: TRACK_TOP + TRAVEL,
      behavior: 'instant',
    });
    frame();
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('a barra do navegador que encolhe a cada quadro não atrasa a rolagem', () => {
    start();
    for (const progress of [0.2, 0.3, 0.4]) {
      window.dispatchEvent(new Event('resize'));
      scrollTo(progress);
      frame();
      expect(lastMoment()?.progress).toBeCloseTo(progress);
    }
  });

  it('fora da história não mexe na rolagem quando a página muda de tamanho', () => {
    start();
    scrollTo(1.4);
    frame();
    grow();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('no STAGE CLEAR! (progress = 1), girar a tela mantém a cena tanto ao crescer quanto ao encolher', () => {
    start();
    scrollTo(1);
    frame();
    onProgress.mockClear();
    grow();
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({
      top: TRACK_TOP + 2 * TRAVEL,
      behavior: 'instant',
    });
    expect(onProgress).not.toHaveBeenCalled();

    vi.mocked(window.scrollTo).mockClear();
    Object.defineProperty(track, 'offsetHeight', { value: TRAVEL + 740, configurable: true });
    observers.resized();
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({
      top: TRACK_TOP + TRAVEL,
      behavior: 'instant',
    });
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('com o palco fora da tela, redimensionar não puxa a página de volta para a história', () => {
    start();
    scrollTo(0.5);
    frame();
    observers.intersect(track, false);
    grow();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('no desktop, mudar só a altura da janela segura o quadro até as medidas novas chegarem', () => {
    start();
    scrollTo(0.5);
    frame();
    onProgress.mockClear();
    paint.mockClear();
    vi.stubGlobal('innerHeight', 500);
    Object.defineProperty(stage, 'offsetHeight', { value: 500, configurable: true });
    Object.defineProperty(stage, 'clientHeight', { value: 500, configurable: true });
    window.dispatchEvent(new Event('resize'));
    scrollTo(0.31);
    frame();
    expect(paint).not.toHaveBeenCalled();
    vi.mocked(window.scrollTo).mockImplementation((options) => {
      vi.stubGlobal('scrollY', (options as ScrollToOptions).top);
    });
    Object.defineProperty(track, 'offsetHeight', { value: 2 * TRAVEL + 500, configurable: true });
    observers.resized();
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({
      top: TRACK_TOP + TRAVEL,
      behavior: 'instant',
    });
    frame();
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('cruzar a altura baixa (LOW_STAGE) repinta mesmo quando a grade do canvas não muda', () => {
    vi.stubGlobal('devicePixelRatio', 1);
    Object.defineProperty(stage, 'clientWidth', { value: 1280, configurable: true });
    Object.defineProperty(stage, 'clientHeight', { value: 544, configurable: true });
    observers.resized();
    const tallSize = paint.mock.lastCall?.[1];
    expect(tallSize).toEqual({ width: 320, height: 136, feet: 102 });

    paint.mockClear();
    Object.defineProperty(stage, 'clientHeight', { value: 543, configurable: true });
    observers.resized();
    expect(paint).toHaveBeenCalledOnce();
    expect(paint.mock.lastCall?.[1]).toEqual({ width: 320, height: 136, feet: 82 });
  });

  it('resize com a aba oculta seguido de medição não descarta o primeiro quadro na volta', () => {
    start();
    hideTab(true);
    vi.stubGlobal('innerWidth', 844);
    window.dispatchEvent(new Event('resize'));
    observers.resized();
    hideTab(false);
    paint.mockClear();
    scrollTo(0.4);
    frame();
    expect(paint).toHaveBeenCalledOnce();
    expect(lastMoment()?.progress).toBeCloseTo(0.4);
  });

  it('o relógio das partículas não salta depois de uma pausa', () => {
    start();
    scrollTo(0.55);
    frame();
    const before = lastMoment()?.seconds ?? 0;
    hideTab(true);
    expect([frames.length, waiting()]).toEqual([0, false]);
    now += 60_000;
    hideTab(false);
    frame();
    expect((lastMoment()?.seconds ?? 0) - before).toBeLessThanOrEqual(0.1);
  });

  it('nada roda fora da tela', () => {
    start();
    scrollTo(1);
    frame();
    expect(waiting()).toBe(true);
    observers.intersect(track, false);
    expect([frames.length, waiting()]).toEqual([0, false]);
    paint.mockClear();
    scrollTo(1.4);
    expect(frames).toHaveLength(0);
    observers.intersect(track, true);
    frame(50);
    expect(paint).toHaveBeenCalled();
  });

  it('rente ao começo do mural já conta como fora da tela', () => {
    expect(observers.intersection.map(({ rootMargin }) => rootMargin)).toEqual(['-1px 0px']);
  });

  it('ao reaparecer lê de novo a posição, que não acompanha enquanto está fora', () => {
    start();
    scrollTo(1);
    frame();
    observers.intersect(track, false);
    scrollTo(0.3);
    observers.intersect(track, true);
    frame();
    expect(lastMoment()?.progress).toBeCloseTo(0.3);
  });

  it('leva a rolagem a um ponto da história', () => {
    start();
    engine.scrollToProgress(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: TRACK_TOP + TRAVEL, behavior: 'instant' });
  });

  it('desliza suavemente até o próximo balão e cede o controle ao wheel ou toque', () => {
    start();
    expect(engine.isStageInteractive()).toBe(true);
    vi.mocked(window.scrollTo).mockImplementation((options) => {
      vi.stubGlobal('scrollY', (options as ScrollToOptions).top);
    });
    const done = vi.fn();
    engine.glideToProgress(0.18, done);
    frame(0);
    frame(400);
    frame(16);
    expect(lastMoment()?.progress).toBeGreaterThan(0);
    expect(lastMoment()?.progress).toBeLessThan(0.18);
    expect(done).not.toHaveBeenCalled();

    frame(900);
    frame(16);
    expect(lastMoment()?.progress).toBeCloseTo(0.18, 2);
    expect(done).toHaveBeenCalledOnce();

    // Se o convidado rola no meio do caminho, o deslize para imediatamente.
    const interrupted = vi.fn();
    engine.glideToProgress(0.42, interrupted);
    frame(0);
    frame(150);
    frame(16);
    window.dispatchEvent(new Event('wheel'));
    expect(interrupted).toHaveBeenCalledOnce();
    const afterWheel = lastMoment()?.progress ?? 0;
    frame(500);
    expect(lastMoment()?.progress).toBeCloseTo(afterWheel, 3);

    // Se outra rolagem move a página (barra lateral, âncora, voltar), o deslize também cede.
    const external = vi.fn();
    engine.glideToProgress(0.62, external);
    frame(0);
    vi.stubGlobal('scrollY', TRACK_TOP + 0.9 * TRAVEL);
    frame(16);
    expect(external).toHaveBeenCalledOnce();
  });

  it('salta direto quando já está no destino ou fora do curso interativo', () => {
    start();
    scrollTo(0.18);
    frame();
    const done = vi.fn();
    engine.glideToProgress(0.18, done);
    expect(done).toHaveBeenCalledOnce();
    observers.intersect(track, false);
    expect(engine.isStageInteractive()).toBe(false);
  });

  it('ao sair solta os ouvintes e a memória do canvas', () => {
    start();
    engine.destroy();
    expect(canvas.width).toBe(0);
    scrollTo(0.4);
    observers.intersect(track, true);
    expect(frames).toHaveLength(0);
  });
});
