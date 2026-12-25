import { StillScenes } from './still-scenes';
import { FakeObservers, stubCanvas } from './testing/fake-canvas';
import { STILL_PROGRESS } from './timeline';

describe('StillScenes', () => {
  let observers: FakeObservers;
  let canvases: HTMLCanvasElement[];
  const scene = { paint: vi.fn() };
  const onPhase = vi.fn();

  beforeEach(() => {
    scene.paint.mockClear();
    onPhase.mockClear();
    stubCanvas();
    observers = new FakeObservers();
    canvases = [1, 2, 3].map(() => {
      const act = document.createElement('article');
      act.className = 'act';
      const host = document.createElement('div');
      Object.defineProperty(host, 'clientWidth', { value: 360 });
      Object.defineProperty(host, 'clientHeight', { value: 240 });
      const canvas = document.createElement('canvas');
      host.append(canvas);
      act.append(host);
      return canvas;
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('pinta um momento de cada fase, parado, e não repete com o mesmo tamanho', () => {
    observers.install();
    const stills = new StillScenes({ canvases, scene, onPhase });
    observers.resized();
    observers.resized();
    expect(scene.paint.mock.calls.map(([, , moment]) => moment as unknown)).toEqual(
      [1, 2, 3].map((phase) => ({
        progress: STILL_PROGRESS[phase as 1 | 2 | 3],
        seconds: 0,
        lively: false,
      })),
    );
    stills.destroy();
    expect(canvases.map(({ width }) => width)).toEqual([0, 0, 0]);
    observers.resized();
    expect(scene.paint).toHaveBeenCalledTimes(3);
  });

  it('avisa a fase da cena que está no meio da tela', () => {
    observers.install();
    new StillScenes({ canvases, scene, onPhase });
    const act = canvases[1]?.closest('.act');
    if (!act) {
      throw new Error('Cena sem ato.');
    }
    observers.intersect(act, true);
    observers.intersect(act, false);
    expect(onPhase.mock.calls).toEqual([[2]]);
  });

  it('sem os observadores ainda mostra as três cenas', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    new StillScenes({ canvases, scene, onPhase });
    expect(scene.paint).toHaveBeenCalledTimes(3);
  });
});
