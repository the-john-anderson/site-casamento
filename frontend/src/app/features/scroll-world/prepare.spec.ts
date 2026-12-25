import { whenIdle } from './prepare';

/** Cena que precisa de `tasks` tarefas e anota quantas fez em cada chamada. */
function fakeScene(tasks: number): { prepare: (hasTime: () => boolean) => boolean; left: number } {
  return {
    left: tasks,
    prepare(hasTime) {
      while (this.left > 0 && hasTime()) {
        this.left -= 1;
      }
      return this.left === 0;
    },
  };
}

describe('whenIdle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('usa a folga do navegador e volta enquanto sobrar trabalho', () => {
    const waiting: IdleRequestCallback[] = [];
    vi.stubGlobal('requestIdleCallback', (work: IdleRequestCallback) => waiting.push(work));
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const scene = fakeScene(3);
    const stop = whenIdle(scene);
    const idle = (free: number): void => {
      let left = free;
      waiting.shift()?.({ didTimeout: false, timeRemaining: () => left-- });
    };
    idle(6);
    expect(scene.left).toBe(1);
    idle(6);
    expect(scene.left).toBe(0);
    expect(waiting).toHaveLength(0);
    stop();
    expect(cancelIdleCallback).toHaveBeenCalledOnce();
  });

  it('sem requestIdleCallback trabalha em fatias e para quando pedem', () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    vi.useFakeTimers();
    const scene = { prepare: vi.fn((hasTime: () => boolean) => !hasTime()) };
    const stop = whenIdle(scene);
    vi.advanceTimersByTime(65);
    expect(scene.prepare).toHaveBeenCalledTimes(2);
    stop();
    vi.advanceTimersByTime(500);
    expect(scene.prepare).toHaveBeenCalledTimes(2);
  });
});
