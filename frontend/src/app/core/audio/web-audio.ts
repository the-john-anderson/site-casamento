import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, inject, PLATFORM_ID, Service, signal } from '@angular/core';

import { type AudioService } from './audio-service';
import { MutePreference } from './mute-preference';
import { ADD_TO_BAG, CLICK, coinNotes, LEVEL_UP, type Note, OVERKILL, soundLength } from './sounds';

const BGM_URL = '/assets/audio/bgm-pokemart.ogg';
const BGM_GAIN = 0.34;
const BGM_DUCKED_GAIN = 0.07;
const BGM_FADE_IN_S = 2.5;
const MASTER_GAIN = 0.85;
const MUTE_FADE_S = 0.08;
const ATTACK_S = 0.004;
const SILENCE = 0.0001;
const COIN_INTERVAL_MS = 65;
const OVERKILL_INTERVAL_MS = 420;
/** Gestos em que o navegador libera o áudio. `pointerdown` não vale no toque. */
const GESTURES = ['pointerup', 'keydown', 'click'] as const;

interface Graph {
  readonly context: AudioContext;
  readonly master: GainNode;
  readonly effects: GainNode;
  readonly music: GainNode;
}

/**
 * Efeitos sintetizados na hora (0 KB) e a trilha em loop, baixada só depois do primeiro gesto e
 * só se houver som ligado. Com a aba escondida o contexto inteiro pausa: uma fanfarra pedida
 * nesse intervalo toca quando o convidado volta (por exemplo, do app do banco).
 */
@Service()
export class WebAudio implements AudioService {
  private readonly document = inject(DOCUMENT);
  private readonly preference = inject(MutePreference);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly unlockedState = signal(false);
  readonly muted = this.preference.muted;
  readonly unlocked = this.unlockedState.asReadonly();

  private graph: Graph | null = null;
  private musicWanted = false;
  private music: 'idle' | 'loading' | 'playing' = 'idle';
  private lastCoinAt = Number.NEGATIVE_INFINITY;
  private lastOverkillAt = Number.NEGATIVE_INFINITY;
  private readonly teardown = new AbortController();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.teardown.abort();
      safely(() => this.graph?.context.close());
      this.graph = null;
    });
    if (this.isBrowser) {
      this.listen();
    }
  }

  unlock(): void {
    if (!this.isBrowser) {
      return;
    }
    this.unlockedState.set(true);
    this.wake();
  }

  toggleMute(): void {
    this.preference.toggle();
    if (this.muted()) {
      this.sleep();
    } else {
      // Quem liga o som quer ouvir a loja, mesmo tendo entrado por um link sem Press Start.
      this.musicWanted = true;
      this.unlock();
    }
  }

  playClick(): void {
    this.play(CLICK);
  }

  playCoin(percent: number): void {
    const now = performance.now();
    if (percent > 100) {
      if (now - this.lastOverkillAt >= OVERKILL_INTERVAL_MS) {
        this.lastOverkillAt = now;
        this.play(OVERKILL);
      }
    } else if (now - this.lastCoinAt >= COIN_INTERVAL_MS) {
      this.lastCoinAt = now;
      this.play(coinNotes(percent));
    }
  }

  playAddToBag(): void {
    this.play(ADD_TO_BAG);
  }

  playLevelUp(): void {
    this.duckMusic(soundLength(LEVEL_UP));
    this.play(LEVEL_UP);
  }

  startBgm(): void {
    this.musicWanted = true;
    this.loadMusic();
  }

  private listen(): void {
    const { signal } = this.teardown;
    for (const type of GESTURES) {
      this.document.addEventListener(
        type,
        () => {
          if (this.graph?.context.state !== 'running' && isRealGesture()) {
            this.unlock();
          }
        },
        { capture: true, passive: true, signal },
      );
    }
    this.document.addEventListener(
      'visibilitychange',
      () => {
        if (this.document.hidden) {
          safely(() => this.graph?.context.suspend());
        } else if (this.graph) {
          this.wake();
        }
      },
      { signal },
    );
  }

  /** Liga o contexto se o convidado já liberou o áudio e quer som. */
  private wake(): void {
    if (this.muted() || !this.unlocked() || this.document.hidden) {
      return;
    }
    this.graph ??= createGraph();
    const graph = this.graph;
    if (graph) {
      safely(() => {
        fadeTo(graph.master.gain, MASTER_GAIN, graph.context.currentTime, MUTE_FADE_S);
        return graph.context.resume();
      });
      this.loadMusic();
    }
  }

  private sleep(): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    safely(() => {
      fadeTo(graph.master.gain, 0, graph.context.currentTime, MUTE_FADE_S);
    });
    setTimeout(() => {
      if (this.muted()) {
        safely(() => graph.context.suspend());
      }
    }, MUTE_FADE_S * 2000);
  }

  private play(notes: readonly Note[]): void {
    const graph = this.graph;
    if (!graph || this.muted()) {
      return;
    }
    safely(() => {
      const start = graph.context.currentTime;
      for (const note of notes) {
        scheduleNote(graph, note, start + note.at);
      }
    });
  }

  private duckMusic(seconds: number): void {
    const graph = this.graph;
    if (!graph || this.music !== 'playing' || this.muted()) {
      return;
    }
    safely(() => {
      const now = graph.context.currentTime;
      fadeTo(graph.music.gain, BGM_DUCKED_GAIN, now, 0.12);
      graph.music.gain.setValueAtTime(BGM_DUCKED_GAIN, now + seconds);
      graph.music.gain.linearRampToValueAtTime(BGM_GAIN, now + seconds + 0.8);
    });
  }

  private loadMusic(): void {
    const graph = this.graph;
    if (!graph || !this.musicWanted || this.muted() || this.music !== 'idle') {
      return;
    }
    this.music = 'loading';
    void this.startMusic(graph).then((started) => {
      // Sem rede ou sem suporte a Ogg o site segue só com os efeitos, e o próximo gesto que
      // religar o som tenta de novo.
      this.music = started ? 'playing' : 'idle';
    });
  }

  private async startMusic(graph: Graph): Promise<boolean> {
    try {
      const response = await fetch(BGM_URL, { signal: this.teardown.signal });
      if (!response.ok) {
        return false;
      }
      const { context, music } = graph;
      const source = context.createBufferSource();
      source.buffer = await context.decodeAudioData(await response.arrayBuffer());
      source.loop = true;
      source.connect(music);
      source.start();
      fadeTo(music.gain, BGM_GAIN, context.currentTime, BGM_FADE_IN_S);
      return true;
    } catch {
      return false;
    }
  }
}

/** Esc e teclas modificadoras não liberam áudio: criar o contexto ali só renderia um aviso. */
function isRealGesture(): boolean {
  return !('userActivation' in navigator) || navigator.userActivation.isActive;
}

function createGraph(): Graph | null {
  if (typeof AudioContext === 'undefined') {
    return null;
  }
  try {
    const context = new AudioContext();
    const master = context.createGain();
    const limiter = context.createDynamicsCompressor();
    const effects = context.createGain();
    const music = context.createGain();
    master.gain.value = MASTER_GAIN;
    music.gain.value = 0;
    effects.connect(master);
    music.connect(master);
    master.connect(limiter);
    limiter.connect(context.destination);
    return { context, master, effects, music };
  } catch {
    return null;
  }
}

function scheduleNote({ context, effects }: Graph, note: Note, start: number): void {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  const end = start + note.duration;
  oscillator.type = note.wave;
  oscillator.frequency.setValueAtTime(note.frequency, start);
  if (note.slideTo !== undefined) {
    oscillator.frequency.exponentialRampToValueAtTime(note.slideTo, end);
  }
  envelope.gain.setValueAtTime(SILENCE, start);
  envelope.gain.linearRampToValueAtTime(note.gain, start + ATTACK_S);
  envelope.gain.setValueAtTime(note.gain, start + note.duration * 0.55);
  envelope.gain.exponentialRampToValueAtTime(SILENCE, end);
  oscillator.connect(envelope);
  envelope.connect(effects);
  oscillator.onended = () => {
    envelope.disconnect();
  };
  oscillator.start(start);
  oscillator.stop(end + 0.01);
}

function fadeTo(param: AudioParam, value: number, now: number, seconds: number): void {
  const current = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
  param.linearRampToValueAtTime(value, now + seconds);
}

/** O som é enfeite: contexto fechado, política do navegador ou aparelho sem saída não quebram a loja. */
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
