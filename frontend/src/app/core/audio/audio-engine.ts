import { InjectionToken } from '@angular/core';

import { type MusicScene } from './audio-service';
import { type EffectNote } from './sound-effects';

/** Estados possíveis do AudioContext (inclui `"interrupted"` emitido pelo Safari no iOS). */
export type NativeAudioState = AudioContextState | 'interrupted';

/** Subconjunto mínimo do AudioContext nativo usado antes de o chunk do Tone.js chegar. */
export interface NativeAudioContextLike {
  readonly state: NativeAudioState;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

/** Contrato do motor musical carregado sob demanda (fora do bundle inicial). */
export interface AudioEngine {
  readonly state: NativeAudioState;

  /** Começa a trilha na cena, ou só troca de cena se ela já anda. */
  startMusic(scene: MusicScene): void;
  setScene(scene: MusicScene): void;
  setMuted(muted: boolean): void;
  setMusicMuted(muted: boolean): void;
  /** Aba escondida: pausa tudo e descansa o aparelho; ao voltar, segue do mesmo ponto. */
  setHidden(hidden: boolean): void;
  /** Tenta acordar o AudioContext; só pega dentro de um gesto ou depois de um. */
  resume(): void;
  playNotes(notes: readonly EffectNote[]): void;
  duckMusic(durationSeconds: number): void;
  dispose(): void;
}

/** Módulo carregado dinamicamente por `preload()` / primeiro gesto. */
export interface AudioEngineModule {
  createEngine(rawContext: AudioContext): AudioEngine;
}

export type AudioEngineLoader = () => Promise<AudioEngineModule>;

/** Fábrica de AudioContext nativo (substituível nos testes sem Web Audio). */
export type RawAudioContextFactory = () => NativeAudioContextLike | null;

/** Carrega `tone-engine.ts` sob demanda para manter o Tone.js fora do bundle inicial. */
export const AUDIO_ENGINE_LOADER = new InjectionToken<AudioEngineLoader>('AUDIO_ENGINE_LOADER', {
  factory: (): AudioEngineLoader => () => import('./tone-engine'),
});

/** Cria o AudioContext nativo sincronamente dentro do gesto do convidado. */
export const RAW_AUDIO_CONTEXT_FACTORY = new InjectionToken<RawAudioContextFactory>(
  'RAW_AUDIO_CONTEXT_FACTORY',
  {
    factory: (): RawAudioContextFactory => createBrowserAudioContext,
  },
);

function createBrowserAudioContext(): NativeAudioContextLike | null {
  const scope = globalThis as {
    AudioContext?: new (options?: AudioContextOptions) => AudioContext;
    webkitAudioContext?: new (options?: AudioContextOptions) => AudioContext;
  };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  try {
    return new Ctor({ latencyHint: 'balanced' });
  } catch {
    return null;
  }
}
