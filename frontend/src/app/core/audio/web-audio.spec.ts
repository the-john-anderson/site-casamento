import { TestBed } from '@angular/core/testing';

import { FakeAudioContext } from '../../testing/fake-audio-context';
import { MutePreference } from './mute-preference';
import { coinFrequency, LEVEL_UP, soundLength } from './sounds';
import { WebAudio } from './web-audio';

describe('coinFrequency', () => {
  it('sobe com o percentual e nunca desce', () => {
    const pitches = Array.from({ length: 101 }, (_, percent) => coinFrequency(percent));
    pitches.reduce((previous, current) => {
      expect(current).toBeGreaterThanOrEqual(previous);
      return current;
    });
    expect(pitches[100]).toBeGreaterThan((pitches[1] ?? 0) * 7);
  });

  it('segura valores fora de 0 a 100', () => {
    expect(coinFrequency(-5)).toBe(coinFrequency(0));
    expect(coinFrequency(900)).toBe(coinFrequency(100));
  });
});

describe('WebAudio', () => {
  let now = 0;

  function lastContext(): FakeAudioContext {
    const context = FakeAudioContext.instances.at(-1);
    if (!context) {
      throw new Error('Nenhum AudioContext criado');
    }
    return context;
  }

  async function flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
  }

  function setHidden(hidden: boolean): void {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
    document.dispatchEvent(new Event('visibilitychange'));
  }

  beforeEach(() => {
    localStorage.clear();
    FakeAudioContext.instances = [];
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(new ArrayBuffer(8)))),
    );
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('não cria contexto nem baixa a trilha antes de um gesto', () => {
    const audio = TestBed.inject(WebAudio);
    audio.startBgm();
    audio.playClick();
    audio.playLevelUp();
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
    expect(audio.unlocked()).toBe(false);
  });

  it('começa a trilha pedida antes do gesto, em loop, com fade e uma vez só', async () => {
    const audio = TestBed.inject(WebAudio);
    audio.startBgm();
    audio.unlock();
    audio.startBgm();
    await flush();
    audio.unlock();
    await flush();
    const context = lastContext();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0]).toMatchObject({ loop: true, started: true });
    const music = context.sources[0]?.connections[0];
    const fade = context.gains.find((gain) => gain === music)?.gain.events ?? [];
    expect(fade[0]).toEqual(['set', 0, 0]);
    expect(fade.at(-1)?.[1]).toBeGreaterThan(0);
    expect(fade.at(-1)?.[2]).toBeGreaterThan(1);
  });

  it('tenta a trilha de novo se a rede falhou', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('sem rede'));
    const audio = TestBed.inject(WebAudio);
    audio.startBgm();
    audio.unlock();
    await flush();
    expect(lastContext().sources).toHaveLength(0);
    audio.startBgm();
    await flush();
    expect(lastContext().sources).toHaveLength(1);
  });

  it('libera o áudio no primeiro gesto em qualquer lugar da página', () => {
    const audio = TestBed.inject(WebAudio);
    document.dispatchEvent(new Event('pointerup'));
    expect(audio.unlocked()).toBe(true);
    expect(lastContext().state).toBe('running');
    audio.playClick();
    expect(lastContext().oscillators).toHaveLength(2);
  });

  it('limita a moedinha e sobe o tom com o percentual', () => {
    const audio = TestBed.inject(WebAudio);
    audio.unlock();
    audio.playCoin(10);
    audio.playCoin(11);
    now += 30;
    audio.playCoin(12);
    expect(lastContext().oscillators).toHaveLength(2);
    now += 100;
    audio.playCoin(90);
    const [low = 0, , high = 0] = lastContext().frequencies();
    expect(high).toBeGreaterThan(low);
  });

  it('acima de 100% toca outro som, com limite próprio', () => {
    const audio = TestBed.inject(WebAudio);
    audio.unlock();
    audio.playCoin(101);
    const overkill = lastContext().oscillators.length;
    expect(overkill).toBeGreaterThan(2);
    now += 100;
    audio.playCoin(150);
    expect(lastContext().oscillators).toHaveLength(overkill);
    now += 500;
    audio.playCoin(150);
    expect(lastContext().oscillators).toHaveLength(overkill * 2);
  });

  it('abaixa a trilha durante a fanfarra e devolve depois', async () => {
    const audio = TestBed.inject(WebAudio);
    audio.startBgm();
    audio.unlock();
    await flush();
    const context = lastContext();
    const music = context.gains.find((gain) => gain === context.sources[0]?.connections[0]);
    const before = music?.gain.value ?? 0;
    audio.playLevelUp();
    expect(context.oscillators).toHaveLength(LEVEL_UP.length);
    const ramps = music?.gain.events.filter(([kind]) => kind === 'linear') ?? [];
    expect(ramps.at(-2)?.[1]).toBeLessThan(before);
    expect(ramps.at(-1)?.[1]).toBe(before);
    expect(ramps.at(-1)?.[2]).toBeGreaterThan(soundLength(LEVEL_UP));
  });

  it('no mudo fica calado, não baixa nada e lembra da escolha', async () => {
    const audio = TestBed.inject(WebAudio);
    audio.toggleMute();
    audio.startBgm();
    audio.unlock();
    audio.playClick();
    await flush();
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    TestBed.inject(MutePreference).restore();
    const next = TestBed.inject(WebAudio);
    expect(next.muted()).toBe(true);
    next.toggleMute();
    await flush();
    expect(next.muted()).toBe(false);
    expect(lastContext().sources).toHaveLength(1);
  });

  it('silencia com fade e depois pausa o contexto', () => {
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const audio = TestBed.inject(WebAudio);
    audio.unlock();
    const context = lastContext();
    const master = context.gains[0];
    audio.toggleMute();
    expect(master?.gain.events.at(-1)?.[1]).toBe(0);
    expect(context.state).toBe('running');
    vi.advanceTimersByTime(500);
    expect(context.state).toBe('suspended');
    audio.toggleMute();
    expect(context.state).toBe('running');
    expect(master?.gain.events.at(-1)?.[1]).toBeGreaterThan(0);
  });

  it('pausa com a aba escondida, volta com ela e guarda a fanfarra para a volta', () => {
    const audio = TestBed.inject(WebAudio);
    audio.unlock();
    const context = lastContext();
    setHidden(true);
    expect(context.state).toBe('suspended');
    audio.playLevelUp();
    expect(context.oscillators).toHaveLength(LEVEL_UP.length);
    setHidden(false);
    expect(context.state).toBe('running');
  });

  it('solta os nós quando a nota acaba e fecha o contexto ao ser destruído', () => {
    const audio = TestBed.inject(WebAudio);
    audio.unlock();
    audio.playAddToBag();
    const context = lastContext();
    const [oscillator] = context.oscillators;
    const envelope = context.gains.at(-1);
    expect(envelope?.connections).toHaveLength(1);
    context.oscillators.at(-1)?.onended?.();
    expect(envelope?.connections).toHaveLength(0);
    expect(oscillator?.stoppedAt).toBeGreaterThan(oscillator?.startedAt ?? 0);
    TestBed.resetTestingModule();
    expect(context.state).toBe('closed');
  });

  it.each([
    ['ausente', undefined],
    [
      'que lança',
      vi.fn(() => {
        throw new Error('sem saída de áudio');
      }),
    ],
  ])('não lança com AudioContext %s', (_, implementation) => {
    vi.stubGlobal('AudioContext', implementation);
    const audio = TestBed.inject(WebAudio);
    expect(() => {
      audio.startBgm();
      audio.unlock();
      audio.playClick();
      audio.playCoin(50);
      audio.playCoin(500);
      audio.playAddToBag();
      audio.playLevelUp();
      audio.toggleMute();
      audio.toggleMute();
    }).not.toThrow();
  });
});
