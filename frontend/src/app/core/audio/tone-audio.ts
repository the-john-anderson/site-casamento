import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, inject, PLATFORM_ID, Service, signal } from '@angular/core';

import { Stage } from '../stage/stage';
import {
  AUDIO_ENGINE_LOADER,
  type AudioEngine,
  type AudioEngineModule,
  type NativeAudioContextLike,
  RAW_AUDIO_CONTEXT_FACTORY,
} from './audio-engine';
import { AudioPreference } from './audio-preference';
import { AudioService, type MusicScene, type SoundEffect } from './audio-service';
import {
  ADD_TO_BAG_NOTES,
  BACK_NOTES,
  BROKE_NOTES,
  clickNotesForStep,
  COIN_COOLDOWN_MS,
  coinPairForPercent,
  type EffectNote,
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

/** Gestos que desbloqueiam áudio no Chrome, Firefox e iOS Safari (`touchend` + `click`). */
const GESTURES = ['touchend', 'click', 'keydown'] as const;

/** Validade do acorde do PRESS START: com rede lenta ele tocaria sozinho, já em outra página. */
const POWER_ON_LIMIT_MS = 1500;

/** Teclas que não contam como gesto de áudio (evita tentar desbloquear em Esc, Tab ou modificadoras). */
const IGNORED_KEYS = new Set([
  'Alt',
  'AltGraph',
  'CapsLock',
  'Control',
  'Escape',
  'Meta',
  'NumLock',
  'ScrollLock',
  'Shift',
  'Tab',
]);

/**
 * Motor musical do navegador com Tone.js carregado sob demanda.
 * Antes do primeiro gesto não cria AudioContext nem agenda notas; `preload()` baixa o chunk
 * antecipadamente para o `powerOn()` do PRESS START tocar no mesmo instante do clique.
 */
@Service()
export class ToneAudio extends AudioService {
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly preference = inject(AudioPreference);
  private readonly stage = inject(Stage);
  private readonly loadModule = inject(AUDIO_ENGINE_LOADER);
  private readonly createRawContext = inject(RAW_AUDIO_CONTEXT_FACTORY);

  private readonly unlockedState = signal(false);
  override readonly muted = this.preference.muted;
  override readonly musicMuted = this.preference.musicMuted;
  override readonly unlocked = this.unlockedState.asReadonly();

  private readonly teardown = new AbortController();
  private destroyed = false;
  private scene: MusicScene = 'title';
  private rawContext: NativeAudioContextLike | null = null;
  private modulePromise: Promise<AudioEngineModule> | null = null;
  private loadedModule: AudioEngineModule | null = null;
  private engine: AudioEngine | null = null;
  /** O motor não montou neste aparelho: não insiste a cada toque. */
  private engineBroken = false;

  private musicRequested = false;
  /** Quando o acorde do PRESS START foi pedido, enquanto ele não toca. */
  private powerOnAt: number | null = null;
  private pendingLevelUp = false;

  private clickStep = 0;
  private lastPhaseAt = Number.NEGATIVE_INFINITY;
  private lastCoinAt = Number.NEGATIVE_INFINITY;
  private lastOverkillAt = Number.NEGATIVE_INFINITY;

  private readonly onContextStateChange = (): void => {
    // Ligação ou Siri no iOS deixam o contexto "interrupted": o relógio dele para junto, então nada
    // se acumula. Quando o sistema devolve o som, às vezes como "suspended", é só acordar.
    if (this.rawContext?.state === 'suspended') {
      this.wake();
    }
  };

  constructor() {
    super();
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.teardown.abort();
      this.rawContext?.removeEventListener?.('statechange', this.onContextStateChange);
      if (this.engine) {
        safely(() => {
          this.engine?.dispose();
        });
        this.engine = null;
      } else if (this.rawContext) {
        safely(() => this.rawContext?.close());
      }
      this.rawContext = null;
    });

    if (this.isBrowser) {
      this.listen();
    }
  }

  override preload(): void {
    if (!this.isBrowser || this.destroyed || this.muted()) {
      return;
    }
    this.startModuleDownload();
  }

  override powerOn(): void {
    if (!this.isBrowser || this.destroyed) {
      return;
    }
    this.unlockedState.set(true);
    if (this.muted()) {
      return;
    }
    this.musicRequested = true;
    this.powerOnAt = performance.now();
    this.unlockAndBoot();
  }

  override toggleMute(): void {
    this.preference.toggleMute();
    if (!this.isBrowser || this.destroyed) {
      return;
    }
    if (this.muted()) {
      this.powerOnAt = null;
      this.pendingLevelUp = false;
      this.engine?.setMuted(true);
      if (!this.engine && this.rawContext) {
        safely(() => this.rawContext?.suspend());
      }
      return;
    }
    // Com o PRESS START ainda cobrindo a página, tirar do mudo só libera a preferência; a trilha
    // começa no clique do próprio botão PRESS START.
    if (this.stage.gateOpen()) {
      this.preload();
      return;
    }
    this.unlockedState.set(true);
    this.musicRequested = true;
    this.unlockAndBoot();
  }

  override toggleMusic(): void {
    this.preference.toggleMusic();
    if (!this.isBrowser || this.destroyed) {
      return;
    }
    this.engine?.setMusicMuted(this.musicMuted());
    if (!this.musicMuted() && !this.muted() && !this.stage.gateOpen()) {
      this.unlockedState.set(true);
      this.musicRequested = true;
      this.unlockAndBoot();
    }
  }

  override play(effect: SoundEffect): void {
    if (!this.isBrowser || this.destroyed || this.muted() || !this.unlocked()) {
      return;
    }
    if (effect === 'level-up') {
      if (this.document.hidden) {
        this.pendingLevelUp = true;
        return;
      }
      this.triggerLevelUp();
      return;
    }
    if (this.document.hidden || !this.engine) {
      return;
    }
    if (effect === 'phase') {
      const now = performance.now();
      if (now - this.lastPhaseAt < PHASE_COOLDOWN_MS) {
        return;
      }
      this.lastPhaseAt = now;
    }
    const notes = this.notesForEffect(effect);
    this.playSafely(notes);
  }

  override playCoin(percent: number): void {
    if (
      !this.isBrowser ||
      this.destroyed ||
      this.muted() ||
      !this.unlocked() ||
      this.document.hidden ||
      !this.engine
    ) {
      return;
    }
    const now = performance.now();
    if (percent > 100) {
      if (now - this.lastOverkillAt < OVERKILL_COOLDOWN_MS) {
        return;
      }
      this.lastOverkillAt = now;
      this.playSafely(OVERKILL_NOTES);
      return;
    }
    if (now - this.lastCoinAt < COIN_COOLDOWN_MS) {
      return;
    }
    this.lastCoinAt = now;
    const [first, second] = coinPairForPercent(percent);
    this.playSafely([
      { at: 0, duration: 0.048, notes: first, velocity: 0.45, voice: 'lead' },
      { at: 0.046, duration: 0.14, notes: second, velocity: 0.48, voice: 'lead' },
    ]);
  }

  override setScene(scene: MusicScene): void {
    this.scene = scene;
    if (this.engine && !this.destroyed) {
      safely(() => {
        this.engine?.setScene(scene);
      });
    }
  }

  private listen(): void {
    const { signal } = this.teardown;
    for (const type of GESTURES) {
      this.document.addEventListener(
        type,
        (event) => {
          this.onGlobalGesture(event);
        },
        { capture: true, passive: true, signal },
      );
    }
    this.document.addEventListener(
      'visibilitychange',
      () => {
        this.onVisibilityChange();
      },
      { signal },
    );
  }

  private onGlobalGesture(event: Event): void {
    if (this.destroyed || this.muted() || this.document.hidden || this.stage.gateOpen()) {
      return;
    }
    if (!isActivatingGesture(event)) {
      return;
    }
    if (!this.unlocked() || !this.musicRequested) {
      // Entrada direta (/mochila, /privacidade, /termos) ou recarga pós-Start: inicia a trilha
      // no primeiro gesto, sem o acorde do PRESS START.
      this.unlockedState.set(true);
      this.musicRequested = true;
      this.powerOnAt = null;
      this.unlockAndBoot();
      return;
    }
    if (!this.engine) {
      // O download falhou ou ainda não chegou: tenta de novo com o contexto já liberado.
      this.unlockAndBoot();
    } else if (this.engine.state !== 'running') {
      this.wake();
    }
  }

  private onVisibilityChange(): void {
    if (this.destroyed || !this.rawContext) {
      return;
    }
    if (this.engine) {
      this.syncEngine();
    } else if (this.document.hidden) {
      safely(() => this.rawContext?.suspend());
    } else {
      this.wake();
    }
  }

  private wake(): void {
    if (this.destroyed || this.muted() || this.document.hidden) {
      return;
    }
    safely(() => {
      if (this.engine) {
        this.engine.resume();
      } else {
        void this.rawContext?.resume().catch(() => undefined);
      }
    });
  }

  private unlockAndBoot(): void {
    // Libera o contexto nativo sincronamente dentro do gesto do convidado (crítico no iOS/Chrome).
    const raw = this.ensureRawContext();
    if (!raw) {
      return;
    }
    safely(() => raw.resume());

    if (this.engine) {
      this.syncEngine();
      return;
    }
    const { loadedModule } = this;
    if (loadedModule) {
      // Montar a orquestra pesa em telefone simples: primeiro a tela responde ao toque.
      requestAnimationFrame(() => {
        setTimeout(() => {
          this.mountEngine(loadedModule);
        });
      });
      return;
    }
    this.startModuleDownload();
  }

  private ensureRawContext(): NativeAudioContextLike | null {
    if (this.rawContext) {
      return this.rawContext;
    }
    const created = this.createRawContext();
    if (!created) {
      return null;
    }
    created.addEventListener?.('statechange', this.onContextStateChange);
    this.rawContext = created;
    return created;
  }

  private startModuleDownload(): void {
    if (this.loadedModule || this.modulePromise) {
      return;
    }
    silenceToneBanner();
    const request = this.loadModule()
      .then((module) => {
        if (this.destroyed) {
          return module;
        }
        this.loadedModule = module;
        if (this.unlocked() && !this.muted() && this.rawContext && !this.engine) {
          this.mountEngine(module);
        }
        return module;
      })
      .catch(() => {
        // Sem rede ou falha no chunk: limpa para tentar de novo no próximo gesto, sem quebrar o site.
        this.modulePromise = null;
        return null;
      });
    this.modulePromise = request.then((module) => {
      if (!module) {
        throw new Error('motor indisponível');
      }
      return module;
    });
    // Evita rejeição não tratada quando `preload()` falha sozinho.
    void this.modulePromise.catch(() => undefined);
  }

  private mountEngine(module: AudioEngineModule): void {
    if (this.destroyed || this.engine || this.engineBroken || !this.rawContext) {
      return;
    }
    try {
      this.engine = module.createEngine(this.rawContext as AudioContext);
    } catch {
      // Aparelho sem saída de som ou ambiente restrito: segue silencioso.
      this.engineBroken = true;
    }
    this.syncEngine();
  }

  /** Põe o motor no estado que preferências, aba e pedidos pendentes mandam. */
  private syncEngine(): void {
    const { engine } = this;
    if (this.destroyed || !engine) {
      return;
    }
    safely(() => {
      engine.setHidden(this.document.hidden);
      engine.setMusicMuted(this.musicMuted());
      engine.setMuted(this.muted());
      if (this.muted() || this.document.hidden) {
        return;
      }
      if (this.musicRequested) {
        engine.startMusic(this.scene);
      }
      if (this.powerOnAt !== null) {
        if (performance.now() - this.powerOnAt < POWER_ON_LIMIT_MS) {
          engine.playNotes(POWER_ON_NOTES);
        }
        this.powerOnAt = null;
      }
      if (this.pendingLevelUp) {
        this.triggerLevelUp();
      }
    });
  }

  private triggerLevelUp(): void {
    if (!this.engine) {
      this.pendingLevelUp = true;
      return;
    }
    this.pendingLevelUp = false;
    safely(() => {
      this.engine?.duckMusic(LEVEL_UP_DURATION_SECONDS);
      this.engine?.playNotes(LEVEL_UP_NOTES);
    });
  }

  private playSafely(notes: readonly EffectNote[]): void {
    safely(() => {
      this.engine?.playNotes(notes);
    });
  }

  private notesForEffect(effect: Exclude<SoundEffect, 'level-up'>): readonly EffectNote[] {
    switch (effect) {
      case 'click':
        return clickNotesForStep(this.clickStep++);
      case 'phase':
        return PHASE_NOTES;
      case 'inspect':
        return INSPECT_NOTES;
      case 'broke':
        return BROKE_NOTES;
      case 'add-to-bag':
        return ADD_TO_BAG_NOTES;
      case 'back':
        return BACK_NOTES;
      case 'message-common':
        return MESSAGE_COMMON_NOTES;
      case 'message-immortal':
        return MESSAGE_IMMORTAL_NOTES;
    }
  }
}

function isActivatingGesture(event: Event): boolean {
  if (event.type === 'keydown') {
    const keyboard = event as KeyboardEvent;
    if (
      keyboard.ctrlKey ||
      keyboard.metaKey ||
      keyboard.altKey ||
      IGNORED_KEYS.has(keyboard.key) ||
      /^F\d{1,2}$/.test(keyboard.key)
    ) {
      return false;
    }
  }
  if (event.type === 'touchend') {
    return true;
  }
  return !('userActivation' in navigator) || navigator.userActivation.isActive;
}

function silenceToneBanner(): void {
  (globalThis as { TONE_SILENCE_LOGGING?: boolean }).TONE_SILENCE_LOGGING = true;
}

/** O som enriquece a experiência, mas falhas de contexto ou dispositivo nunca quebram o site. */
function safely(action: () => unknown): void {
  try {
    const result = action();
    if (result instanceof Promise) {
      result.catch(() => undefined);
    }
  } catch {
    // Segue sem som.
  }
}
