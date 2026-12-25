import {
  type AudioEngine,
  type AudioEngineModule,
  type NativeAudioContextLike,
  type NativeAudioState,
} from '../core/audio/audio-engine';
import { type MusicScene } from '../core/audio/audio-service';
import { type EffectNote } from '../core/audio/sound-effects';

/** Dublê do AudioContext nativo que registra chamadas e simula o estado `"interrupted"` do iOS. */
export class FakeNativeAudioContext implements NativeAudioContextLike {
  state: NativeAudioState = 'suspended';
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;
  private readonly listeners = new Map<string, Set<() => void>>();

  resume(): Promise<void> {
    this.resumeCalls++;
    this.state = 'running';
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.suspendCalls++;
    this.state = 'suspended';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closeCalls++;
    this.state = 'closed';
    return Promise.resolve();
  }

  addEventListener(type: string, listener: () => void): void {
    const bucket = this.listeners.get(type) ?? new Set<() => void>();
    bucket.add(listener);
    this.listeners.set(type, bucket);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emitState(next: NativeAudioState): void {
    this.state = next;
    for (const listener of this.listeners.get('statechange') ?? []) {
      listener();
    }
  }
}

/** Dublê do motor Tone.js para testar `ToneAudio` sem Web Audio real. */
export class FakeToneEngine implements AudioEngine {
  readonly startedScenes: MusicScene[] = [];
  readonly sceneChanges: MusicScene[] = [];
  readonly played: (readonly EffectNote[])[] = [];
  readonly ducks: number[] = [];
  muted = false;
  musicMuted = false;
  hidden = false;
  resumeCalls = 0;
  disposed = false;

  constructor(private readonly rawContext?: NativeAudioContextLike) {}

  get state(): NativeAudioState {
    return this.rawContext?.state ?? 'running';
  }

  startMusic(scene: MusicScene): void {
    this.startedScenes.push(scene);
  }

  setScene(scene: MusicScene): void {
    this.sceneChanges.push(scene);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  setMusicMuted(muted: boolean): void {
    this.musicMuted = muted;
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
  }

  resume(): void {
    this.resumeCalls++;
    void this.rawContext?.resume();
  }

  playNotes(notes: readonly EffectNote[]): void {
    this.played.push(notes);
  }

  duckMusic(durationSeconds: number): void {
    this.ducks.push(durationSeconds);
  }

  dispose(): void {
    this.disposed = true;
    void this.rawContext?.close();
  }
}

/** Controlador de carga assíncrona do motor para testar preload, clique rápido e erro de rede. */
export class FakeToneHarness {
  readonly contexts: FakeNativeAudioContext[] = [];
  readonly engines: FakeToneEngine[] = [];
  loadCalls = 0;
  private deferred: {
    resolve: (module: AudioEngineModule) => void;
    reject: (reason: Error) => void;
  } | null = null;
  private mode: 'immediate' | 'manual' | 'fail-once' = 'immediate';

  setMode(mode: 'immediate' | 'manual' | 'fail-once'): void {
    this.mode = mode;
  }

  readonly createRawContext = (): NativeAudioContextLike => {
    const context = new FakeNativeAudioContext();
    this.contexts.push(context);
    return context;
  };

  readonly loadModule = (): Promise<AudioEngineModule> => {
    this.loadCalls++;
    if (this.mode === 'fail-once') {
      this.mode = 'immediate';
      return Promise.reject(new TypeError('falha ao baixar motor'));
    }
    const module = this.buildModule();
    if (this.mode === 'manual') {
      return new Promise<AudioEngineModule>((resolve, reject) => {
        this.deferred = { resolve, reject };
      });
    }
    return Promise.resolve(module);
  };

  resolveLoad(): void {
    const pending = this.deferred;
    this.deferred = null;
    pending?.resolve(this.buildModule());
  }

  rejectLoad(message = 'erro de rede'): void {
    const pending = this.deferred;
    this.deferred = null;
    pending?.reject(new Error(message));
  }

  lastContext(): FakeNativeAudioContext {
    const context = this.contexts.at(-1);
    if (!context) {
      throw new Error('Nenhum FakeNativeAudioContext criado');
    }
    return context;
  }

  lastEngine(): FakeToneEngine {
    const engine = this.engines.at(-1);
    if (!engine) {
      throw new Error('Nenhum FakeToneEngine criado');
    }
    return engine;
  }

  private buildModule(): AudioEngineModule {
    return {
      createEngine: (raw: AudioContext): AudioEngine => {
        const engine = new FakeToneEngine(raw);
        this.engines.push(engine);
        return engine;
      },
    };
  }
}
