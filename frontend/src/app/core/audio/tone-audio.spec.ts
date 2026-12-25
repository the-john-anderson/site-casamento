import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { FakeToneHarness } from '../../testing/fake-tone-engine';
import { Stage } from '../stage/stage';
import { AUDIO_ENGINE_LOADER, RAW_AUDIO_CONTEXT_FACTORY } from './audio-engine';
import { AudioPreference } from './audio-preference';
import { AudioService } from './audio-service';
import {
  ADD_TO_BAG_NOTES,
  BACK_NOTES,
  BROKE_NOTES,
  COIN_COOLDOWN_MS,
  INSPECT_NOTES,
  LEVEL_UP_DURATION_SECONDS,
  LEVEL_UP_NOTES,
  MESSAGE_COMMON_NOTES,
  MESSAGE_IMMORTAL_NOTES,
  OVERKILL_COOLDOWN_MS,
  OVERKILL_NOTES,
  PHASE_COOLDOWN_MS,
  PHASE_NOTES,
  POWER_ON_NOTES,
} from './sound-effects';
import { provideAudio } from './provide-audio';
import { SilentAudio } from './silent-audio';
import { ToneAudio } from './tone-audio';

describe('provideAudio', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('usa SilentAudio no servidor e ToneAudio no navegador', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }, provideAudio()],
    });
    expect(TestBed.inject(AudioService)).toBeInstanceOf(SilentAudio);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, provideAudio()],
    });
    expect(TestBed.inject(AudioService)).toBeInstanceOf(ToneAudio);
  });
});

describe('ToneAudio', () => {
  let harness: FakeToneHarness;
  let audio: ToneAudio;
  let stage: Stage;
  let now = 10_000;

  async function flush(): Promise<void> {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve));
  }

  function setHidden(hidden: boolean): void {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
    document.dispatchEvent(new Event('visibilitychange'));
  }

  function setup(mode: 'immediate' | 'manual' | 'fail-once' = 'immediate'): void {
    harness = new FakeToneHarness();
    harness.setMode(mode);
    TestBed.configureTestingModule({
      providers: [
        { provide: AUDIO_ENGINE_LOADER, useValue: harness.loadModule },
        { provide: RAW_AUDIO_CONTEXT_FACTORY, useValue: harness.createRawContext },
      ],
    });
    stage = TestBed.inject(Stage);
    audio = TestBed.inject(ToneAudio);
  }

  beforeEach(() => {
    localStorage.clear();
    now = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
      run(now);
      return 0;
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('não cria contexto nem motor antes do gesto além do preload (baixado uma vez só)', async () => {
    setup();
    audio.setScene('phase-1');
    audio.play('click');
    audio.playCoin(50);
    expect(harness.loadCalls).toBe(0);
    expect(harness.contexts).toHaveLength(0);
    expect(harness.engines).toHaveLength(0);
    expect(audio.unlocked()).toBe(false);

    audio.preload();
    audio.preload();
    await flush();
    expect(harness.loadCalls).toBe(1);
    expect(harness.contexts).toHaveLength(0);
    expect(harness.engines).toHaveLength(0);
  });

  it('libera o som no clique e toca o acorde e a camada 1 logo depois de a tela responder', async () => {
    setup();
    audio.setScene('title');
    audio.preload();
    await flush();

    audio.powerOn();
    expect(audio.unlocked()).toBe(true);
    expect(harness.contexts).toHaveLength(1);
    expect(harness.lastContext().resumeCalls).toBe(1);
    expect(harness.engines).toHaveLength(0);
    await flush();
    expect(harness.engines).toHaveLength(1);
    expect(harness.lastEngine().startedScenes).toEqual(['title']);
    expect(harness.lastEngine().played).toEqual([POWER_ON_NOTES]);
  });

  it('libera o contexto no clique e toca o acorde assim que o motor chega em rede lenta', async () => {
    setup('manual');
    audio.setScene('title');
    audio.preload();
    audio.powerOn();

    // Contexto já liberado dentro do clique, mesmo antes do chunk do Tone.js resolver.
    expect(harness.contexts).toHaveLength(1);
    expect(harness.lastContext().resumeCalls).toBe(1);
    expect(harness.engines).toHaveLength(0);

    harness.resolveLoad();
    await flush();

    expect(harness.engines).toHaveLength(1);
    expect(harness.lastEngine().startedScenes).toEqual(['title']);
    expect(harness.lastEngine().played).toEqual([POWER_ON_NOTES]);
  });

  it('não toca o acorde do Start se o motor só chega quando o convidado já está em outra', async () => {
    setup('manual');
    audio.setScene('title');
    audio.powerOn();
    now += 9000;
    audio.setScene('checkout');
    harness.resolveLoad();
    await flush();
    expect(harness.lastEngine().startedScenes).toEqual(['checkout']);
    expect(harness.lastEngine().played).toHaveLength(0);
  });

  it('recupera sem lançar quando o download do motor falha', async () => {
    setup('fail-once');
    audio.preload();
    await flush();
    expect(harness.loadCalls).toBe(1);
    expect(harness.engines).toHaveLength(0);

    audio.powerOn();
    await flush();
    expect(harness.loadCalls).toBe(2);
    expect(harness.engines).toHaveLength(1);
    expect(harness.lastEngine().played).toEqual([POWER_ON_NOTES]);
  });

  it('com PRESS START aberto (stage.gateOpen), toque fora do botão não inicia a música', async () => {
    setup();
    stage.gateOpen.set(true);
    document.dispatchEvent(new Event('click'));
    document.dispatchEvent(new Event('touchend'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await flush();

    expect(audio.unlocked()).toBe(false);
    expect(harness.contexts).toHaveLength(0);
    expect(harness.engines).toHaveLength(0);
  });

  it('sem gate aberto, o primeiro toque ou tecla inicia a trilha sem o acorde de powerOn', async () => {
    setup();
    stage.gateOpen.set(false);
    audio.setScene('checkout');

    // Teclas modificadoras e Escape não desbloqueiam áudio.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true }));
    expect(audio.unlocked()).toBe(false);

    document.dispatchEvent(new Event('touchend'));
    await flush();

    expect(audio.unlocked()).toBe(true);
    expect(harness.lastEngine().startedScenes).toEqual(['checkout']);
    expect(harness.lastEngine().played).toHaveLength(0);
  });

  it('volta de uma ligação no iOS: acorda no toque ou quando o sistema devolve o som', async () => {
    setup();
    audio.preload();
    await flush();
    audio.powerOn();
    await flush();

    const context = harness.lastContext();
    const engine = harness.lastEngine();
    context.emitState('interrupted');
    expect(engine.resumeCalls).toBe(0);

    document.dispatchEvent(new Event('touchend'));
    expect(engine.resumeCalls).toBe(1);

    context.emitState('interrupted');
    context.emitState('suspended');
    expect(engine.resumeCalls).toBe(2);
    expect(context.state).toBe('running');

    // Mudo de propósito não é interrupção: ninguém acorda o contexto.
    audio.toggleMute();
    context.emitState('suspended');
    expect(engine.resumeCalls).toBe(2);
  });

  it('com o motor chegando de aba escondida, guarda acorde e trilha para a volta', async () => {
    setup('manual');
    audio.setScene('phase-1');
    audio.powerOn();
    setHidden(true);
    expect(harness.lastContext().suspendCalls).toBe(1);

    harness.resolveLoad();
    await flush();
    const engine = harness.lastEngine();
    expect(engine.hidden).toBe(true);
    expect(engine.startedScenes).toHaveLength(0);
    expect(engine.played).toHaveLength(0);

    setHidden(false);
    expect(engine.hidden).toBe(false);
    expect(engine.startedScenes).toEqual(['phase-1']);
    expect(engine.played).toEqual([POWER_ON_NOTES]);
  });

  it('guarda o level-up pedido antes de o motor chegar e desiste dele no mudo', async () => {
    setup('manual');
    audio.powerOn();
    audio.play('click');
    audio.play('level-up');
    harness.resolveLoad();
    await flush();
    expect(harness.lastEngine().played).toEqual([POWER_ON_NOTES, LEVEL_UP_NOTES]);

    setHidden(true);
    audio.play('level-up');
    audio.toggleMute();
    setHidden(false);
    audio.toggleMute();
    expect(harness.lastEngine().played).toHaveLength(2);
  });

  it('com o download falhando, tenta de novo no próximo toque', async () => {
    setup('fail-once');
    audio.setScene('checkout');
    document.dispatchEvent(new Event('touchend'));
    await flush();
    expect(harness.loadCalls).toBe(1);
    expect(harness.engines).toHaveLength(0);

    document.dispatchEvent(new Event('touchend'));
    await flush();
    expect(harness.loadCalls).toBe(2);
    expect(harness.lastEngine().startedScenes).toEqual(['checkout']);
  });

  it('se o motor não monta neste aparelho, desiste sem insistir a cada toque', async () => {
    const createEngine = vi.fn(() => {
      throw new Error('sem saída de som');
    });
    harness = new FakeToneHarness();
    TestBed.configureTestingModule({
      providers: [
        { provide: AUDIO_ENGINE_LOADER, useValue: () => Promise.resolve({ createEngine }) },
        { provide: RAW_AUDIO_CONTEXT_FACTORY, useValue: harness.createRawContext },
      ],
    });
    audio = TestBed.inject(ToneAudio);
    audio.powerOn();
    await flush();
    document.dispatchEvent(new Event('touchend'));
    document.dispatchEvent(new Event('touchend'));
    audio.play('click');
    await flush();
    expect(createEngine).toHaveBeenCalledTimes(1);
  });

  it('no mudo vira no-op, lembra preferência e só liga fora do gate', async () => {
    setup();
    stage.gateOpen.set(true);
    audio.toggleMute();
    expect(audio.muted()).toBe(true);

    audio.preload();
    audio.powerOn();
    audio.play('click');
    audio.playCoin(50);
    await flush();
    expect(harness.loadCalls).toBe(0);
    expect(harness.contexts).toHaveLength(0);
    expect(harness.engines).toHaveLength(0);

    // Desmutar com o gate aberto só prepara o preload sem tocar música antes do PRESS START.
    audio.toggleMute();
    await flush();
    expect(audio.muted()).toBe(false);
    expect(harness.loadCalls).toBe(1);
    expect(harness.engines).toHaveLength(0);

    // Mutando de novo e recarregando a instância, a preferência é restaurada.
    audio.toggleMute();
    TestBed.resetTestingModule();
    setup();
    TestBed.inject(AudioPreference).restore();
    expect(audio.muted()).toBe(true);

    // Desmutar fora do gate já liga a trilha.
    stage.gateOpen.set(false);
    audio.setScene('shop');
    audio.toggleMute();
    await flush();
    expect(audio.muted()).toBe(false);
    expect(harness.lastEngine().startedScenes).toEqual(['shop']);
  });

  it('mantém os efeitos ligados quando só a música está desligada', async () => {
    setup();
    audio.preload();
    await flush();
    audio.powerOn();
    await flush();

    const engine = harness.lastEngine();
    audio.toggleMusic();
    expect(audio.musicMuted()).toBe(true);
    expect(engine.musicMuted).toBe(true);

    audio.play('inspect');
    expect(engine.played.at(-1)).toEqual(INSPECT_NOTES);

    audio.toggleMusic();
    expect(audio.musicMuted()).toBe(false);
    expect(engine.musicMuted).toBe(false);
    expect(engine.startedScenes.length).toBeGreaterThanOrEqual(2);
  });

  it('toca todos os efeitos da interface, respeitando cooldown de phase e variação do click', async () => {
    setup();
    audio.preload();
    await flush();
    audio.powerOn();
    await flush();
    const engine = harness.lastEngine();
    engine.played.length = 0;

    audio.play('click');
    audio.play('click');
    expect(engine.played).toHaveLength(2);
    expect(engine.played[0]).not.toEqual(engine.played[1]);

    // Cooldown mínimo de 1,5 s para `phase`.
    audio.play('phase');
    now += PHASE_COOLDOWN_MS - 100;
    audio.play('phase');
    expect(engine.played.filter((item) => item === PHASE_NOTES)).toHaveLength(1);
    now += 200;
    audio.play('phase');
    expect(engine.played.filter((item) => item === PHASE_NOTES)).toHaveLength(2);

    audio.play('inspect');
    audio.play('broke');
    audio.play('add-to-bag');
    audio.play('back');
    audio.play('message-common');
    audio.play('message-immortal');
    expect(engine.played.slice(-6)).toEqual([
      INSPECT_NOTES,
      BROKE_NOTES,
      ADD_TO_BAG_NOTES,
      BACK_NOTES,
      MESSAGE_COMMON_NOTES,
      MESSAGE_IMMORTAL_NOTES,
    ]);
  });

  it('sobe a moedinha com throttle e dispara minifanfarra secreta acima de 100%', async () => {
    setup();
    audio.preload();
    await flush();
    audio.powerOn();
    await flush();
    const engine = harness.lastEngine();
    engine.played.length = 0;

    audio.playCoin(10);
    now += COIN_COOLDOWN_MS - 15;
    audio.playCoin(20);
    expect(engine.played).toHaveLength(1);

    now += 30;
    audio.playCoin(95);
    expect(engine.played).toHaveLength(2);
    expect(engine.played[1]?.[0]?.notes).not.toBe(engine.played[0]?.[0]?.notes);

    // Overkill (> 100%) tem cooldown próprio.
    audio.playCoin(120);
    now += OVERKILL_COOLDOWN_MS - 50;
    audio.playCoin(150);
    expect(engine.played.filter((item) => item === OVERKILL_NOTES)).toHaveLength(1);

    now += 100;
    audio.playCoin(200);
    expect(engine.played.filter((item) => item === OVERKILL_NOTES)).toHaveLength(2);
  });

  it('faz ducking no level-up e guarda o level-up pedido com a aba escondida para a volta', async () => {
    setup();
    audio.preload();
    await flush();
    audio.powerOn();
    await flush();
    const engine = harness.lastEngine();
    engine.played.length = 0;

    audio.play('level-up');
    expect(engine.ducks).toEqual([LEVEL_UP_DURATION_SECONDS]);
    expect(engine.played).toEqual([LEVEL_UP_NOTES]);

    engine.played.length = 0;
    engine.ducks.length = 0;

    setHidden(true);
    expect(engine.hidden).toBe(true);
    audio.play('click');
    audio.playCoin(50);
    audio.play('level-up');
    expect(engine.played).toHaveLength(0);

    setHidden(false);
    expect(engine.hidden).toBe(false);
    expect(engine.ducks).toEqual([LEVEL_UP_DURATION_SECONDS]);
    expect(engine.played).toEqual([LEVEL_UP_NOTES]);
  });

  it('encaminha trocas de cena ao motor e libera recursos ao destruir', async () => {
    setup();
    audio.preload();
    await flush();
    audio.powerOn();
    await flush();
    const engine = harness.lastEngine();

    audio.setScene('phase-2');
    audio.setScene('shop');
    audio.setScene('phase-1');
    expect(engine.sceneChanges).toEqual(['phase-2', 'shop', 'phase-1']);

    TestBed.resetTestingModule();
    expect(engine.disposed).toBe(true);
    expect(harness.lastContext().closeCalls).toBe(1);
  });

  it('não lança sem AudioContext disponível no ambiente', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: RAW_AUDIO_CONTEXT_FACTORY, useValue: () => null },
        { provide: AUDIO_ENGINE_LOADER, useValue: () => Promise.reject(new Error('sem audio')) },
      ],
    });
    const safeAudio = TestBed.inject(ToneAudio);
    expect(() => {
      safeAudio.preload();
      safeAudio.powerOn();
      safeAudio.setScene('shop');
      safeAudio.play('click');
      safeAudio.play('level-up');
      safeAudio.playCoin(50);
      safeAudio.playCoin(150);
      safeAudio.toggleMusic();
      safeAudio.toggleMute();
    }).not.toThrow();
  });
});
