// Só submódulos do Tone.js: a entrada raiz `tone` cria, ao ser importada, um AudioContext com
// relógio em Worker de blob:, que a CSP do nginx bloqueia.
import 'tone/build/esm/core/clock/Transport.js';
import 'tone/build/esm/core/context/Destination.js';

import { Limiter } from 'tone/build/esm/component/dynamics/Limiter.js';
import { Filter } from 'tone/build/esm/component/filter/Filter.js';
import { type BaseContext } from 'tone/build/esm/core/context/BaseContext.js';
import { Context } from 'tone/build/esm/core/context/Context.js';
import { Gain } from 'tone/build/esm/core/context/Gain.js';
import { connect } from 'tone/build/esm/core/context/ToneAudioNode.js';
import { setContext } from 'tone/build/esm/core/Global.js';
import { setLogger } from 'tone/build/esm/core/util/Debug.js';

import { type AudioEngine, type NativeAudioState } from './audio-engine';
import { type MusicScene } from './audio-service';
import {
  ARP_PART,
  BASS_PART,
  BELLS_PART,
  BRASS_PART,
  CELESTA_PART,
  COUNTER_PART,
  type DrumHit,
  durationSeconds,
  HIHAT_PART,
  isCalmNote,
  KICK_PART,
  LAYER_RAMP_SECONDS,
  LEVEL_UP_DUCK_GAIN,
  LOOP_STEPS,
  MUSIC_BPM,
  PAD_PART,
  SCENE_MIX,
  type ScoreNote,
  SNARE_PART,
  STEPS_PER_BAR,
} from './music-score';
import { type EffectNote } from './sound-effects';
import {
  createNoiseSource,
  createRoomImpulse,
  noteToHz,
  NoiseVoice,
  VoiceBank,
  type VoicePatch,
} from './voices';

const MASTER_GAIN = 0.95;
const FADE_SECONDS = 0.07;
const MUSIC_MUTE_FADE_SECONDS = 0.18;
const DUCK_ATTACK_SECONDS = 0.12;
const DUCK_RELEASE_SECONDS = 0.85;
const REVERB_SECONDS = 1.1;
/** Folga mínima para uma nota pedida agora não começar no passado. */
const NOW_MARGIN_SECONDS = 0.008;

type Layer = 0 | 1 | 2 | 3;
const LAYERS: readonly Layer[] = [0, 1, 2, 3];

/** Algo que a partitura toca numa semicolcheia, já com frequências e durações calculadas. */
interface StepEvent {
  readonly layer: Layer;
  readonly calm: boolean;
  readonly play: (time: number) => void;
}

const CELESTA: VoicePatch = {
  volumeDb: -16,
  wave: 'sine',
  envelope: { attack: 0.006, decay: 0.95, sustain: 0, release: 0 },
  fm: {
    ratio: 3,
    index: 1.5,
    envelope: { attack: 0.003, decay: 0.24, sustain: 0, release: 0 },
  },
};
const PAD: VoicePatch = {
  volumeDb: -22.5,
  wave: 'triangle',
  envelope: { attack: 0.22, decay: 0.5, sustain: 0.7, release: 0.6 },
};
const BASS: VoicePatch = {
  volumeDb: -14,
  wave: 'triangle',
  envelope: { attack: 0.01, decay: 0.3, sustain: 0.5, release: 0.12 },
  fm: {
    ratio: 1,
    index: 1.1,
    envelope: { attack: 0.004, decay: 0.16, sustain: 0.25, release: 0.1 },
  },
};
const ARP: VoicePatch = {
  volumeDb: -22,
  wave: 'triangle',
  envelope: { attack: 0.004, decay: 0.26, sustain: 0, release: 0 },
};
const KICK: VoicePatch = {
  volumeDb: -11,
  wave: 'sine',
  envelope: { attack: 0.003, decay: 0.26, sustain: 0, release: 0 },
  drop: { ratio: 3.4, seconds: 0.06 },
};
const STRINGS: VoicePatch = {
  volumeDb: -20,
  wave: 'triangle',
  envelope: { attack: 0.09, decay: 0.3, sustain: 0.8, release: 0.3 },
  fm: {
    ratio: 2,
    index: 0.5,
    envelope: { attack: 0.08, decay: 0.3, sustain: 0.6, release: 0.25 },
  },
  vibratoCents: 7,
};
const BRASS: VoicePatch = {
  volumeDb: -18.5,
  wave: 'sine',
  envelope: { attack: 0.035, decay: 0.25, sustain: 0.65, release: 0.2 },
  fm: {
    ratio: 1,
    index: 3.4,
    envelope: { attack: 0.05, decay: 0.25, sustain: 0.55, release: 0.16 },
  },
};
const BELLS: VoicePatch = {
  volumeDb: -18.5,
  wave: 'sine',
  envelope: { attack: 0.004, decay: 1.4, sustain: 0, release: 0 },
  fm: {
    ratio: 3.5,
    index: 2.4,
    envelope: { attack: 0.002, decay: 0.5, sustain: 0, release: 0 },
  },
};
const EFFECT_LEAD: VoicePatch = {
  volumeDb: -12,
  wave: 'sine',
  envelope: { attack: 0.004, decay: 0.3, sustain: 0.3, release: 0.26 },
  fm: {
    ratio: 2,
    index: 1.4,
    envelope: { attack: 0.003, decay: 0.14, sustain: 0.12, release: 0.12 },
  },
};
const EFFECT_WARM: VoicePatch = {
  volumeDb: -13,
  wave: 'triangle',
  envelope: { attack: 0.012, decay: 0.3, sustain: 0.55, release: 0.3 },
};
const EFFECT_BASS: VoicePatch = {
  volumeDb: -13,
  wave: 'triangle',
  envelope: { attack: 0.008, decay: 0.25, sustain: 0.5, release: 0.24 },
};

/** Motor completo sobre o contexto liberado no gesto, com o relógio por `setTimeout`. */
export function createEngine(rawContext: AudioContext): AudioEngine {
  return createEngineOnContext(
    new Context({
      context: rawContext,
      clockSource: 'timeout',
      lookAhead: 0.12,
      updateInterval: 0.05,
    }),
  );
}

/** Monta a orquestra e os efeitos. Exportada para testes sobre um BaseContext dublado. */
export function createEngineOnContext(context: BaseContext): AudioEngine {
  // O Tone avisa no console quando o contexto ainda está suspenso, situação esperada aqui.
  setLogger({ log: noop, warn: noop });
  setContext(context);

  // --- Mesa de som ---------------------------------------------------------
  const master = new Gain({ context, gain: MASTER_GAIN });
  const limiter = new Limiter({ context, threshold: -3 });
  master.chain(limiter, context.destination);

  const reverb = context.createConvolver();
  connect(reverb, master);
  const loadReverb = (): void => {
    reverb.buffer = createRoomImpulse(context, REVERB_SECONDS);
  };
  if (context.isOffline) {
    loadReverb();
  } else {
    // Depois do acorde agendado: montar a sala não pode atrasar o som do toque.
    setTimeout(loadReverb);
  }

  const musicFilter = new Filter({
    context,
    type: 'lowpass',
    frequency: SCENE_MIX.title.filterHz,
    rolloff: -12,
    Q: 0.7,
  });
  const sceneGain = new Gain({ context, gain: SCENE_MIX.title.musicGain });
  const duckGain = new Gain({ context, gain: 1 });
  const musicSwitch = new Gain({ context, gain: 1 });
  const musicReverbSend = new Gain({ context, gain: 0.3 });
  const stopChorus = connectChorus(context, musicFilter, sceneGain);
  sceneGain.chain(duckGain, musicSwitch, master);
  musicSwitch.connect(musicReverbSend);
  connect(musicReverbSend, reverb);

  const effectsBus = new Gain({ context, gain: 0.9 });
  const effectsFilter = new Filter({ context, type: 'lowpass', frequency: 5200, rolloff: -12 });
  const effectsReverbSend = new Gain({ context, gain: 0.22 });
  effectsFilter.connect(effectsBus);
  connect(effectsReverbSend, reverb);

  // --- Orquestra -----------------------------------------------------------
  const layerGain = (): Gain => new Gain({ context, gain: 0 });
  const layerGains = [layerGain(), layerGain(), layerGain(), layerGain()] as const;
  const [warmLayer, grooveLayer, bandLayer, partyLayer] = layerGains;

  const celesta = new VoiceBank(context, 5, CELESTA, warmLayer);
  const pad = new VoiceBank(context, 8, PAD, warmLayer);
  const bass = new VoiceBank(context, 1, BASS, grooveLayer);
  const arp = new VoiceBank(context, 2, ARP, grooveLayer);
  const kick = new VoiceBank(context, 1, KICK, bandLayer);
  const strings = new VoiceBank(context, 2, STRINGS, bandLayer);
  const noise = createNoiseSource(context);
  const snare = new NoiseVoice(
    context,
    noise,
    {
      volumeDb: -13,
      filter: 'bandpass',
      frequency: 1850,
      q: 0.9,
      envelope: { attack: 0.002, decay: 0.16, sustain: 0, release: 0 },
    },
    bandLayer,
  );
  const hihat = new NoiseVoice(
    context,
    noise,
    {
      volumeDb: -23,
      filter: 'highpass',
      frequency: 8200,
      q: 0.7,
      envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0 },
    },
    bandLayer,
  );
  const brass = new VoiceBank(context, 6, BRASS, partyLayer);
  const bells = new VoiceBank(context, 3, BELLS, partyLayer);

  const effectBanks = {
    lead: new VoiceBank(context, 7, EFFECT_LEAD, effectsBus),
    warm: new VoiceBank(context, 6, EFFECT_WARM, effectsFilter),
    bass: new VoiceBank(context, 2, EFFECT_BASS, effectsFilter),
  };

  // --- Partitura: uma lista de toques por semicolcheia ----------------------
  const steps: StepEvent[][] = Array.from({ length: LOOP_STEPS }, () => []);
  const addNotes = (layer: Layer, bank: VoiceBank, notes: readonly ScoreNote[]): void => {
    for (const note of notes) {
      const frequencies = toFrequencies(note.notes);
      const seconds = durationSeconds(note.duration);
      steps[note.step]?.push({
        layer,
        calm: isCalmNote(note),
        play: (time) => {
          bank.play(frequencies, time, seconds, note.velocity);
        },
      });
    }
  };
  const addHits = (
    hits: readonly DrumHit[],
    play: (time: number, velocity: number) => void,
  ): void => {
    for (const { step, velocity } of hits) {
      steps[step]?.push({
        layer: 2,
        calm: false,
        play: (time) => {
          play(time, velocity);
        },
      });
    }
  };
  addNotes(0, celesta, CELESTA_PART);
  addNotes(0, pad, PAD_PART);
  addNotes(1, bass, BASS_PART);
  addNotes(1, arp, ARP_PART);
  addNotes(2, strings, COUNTER_PART);
  addNotes(3, brass, BRASS_PART);
  addNotes(3, bells, BELLS_PART);
  const kickHz = [noteToHz('A1')];
  addHits(KICK_PART, (time, velocity) => {
    kick.play(kickHz, time, 0, velocity);
  });
  addHits(SNARE_PART, (time, velocity) => {
    snare.play(time, velocity);
  });
  addHits(HIHAT_PART, (time, velocity) => {
    hihat.play(time, velocity);
  });

  // --- Estado ----------------------------------------------------------------
  const { transport } = context;
  let muted = false;
  let musicMuted = false;
  let hidden = false;
  let musicStarted = false;
  let disposed = false;
  let step = 0;
  let scene: MusicScene = 'title';
  let pendingScene: MusicScene | null = null;
  let suspendTimer: ReturnType<typeof setTimeout> | undefined;
  let musicTimer: ReturnType<typeof setTimeout> | undefined;
  let duckedUntil = 0;
  let effectsTimer: ReturnType<typeof setTimeout> | undefined;
  let effectsPlugged = false;
  let effectsUntil = 0;
  const layerTargets = [0, 0, 0, 0];
  const layerSoundsUntil = [0, 0, 0, 0];
  const layerPlugged = [false, false, false, false];

  // Quatro pulsos por semínima bastam para semicolcheias: 8 chamadas de JS por segundo, não 400.
  transport.PPQ = 4;
  transport.bpm.value = MUSIC_BPM;
  transport.scheduleRepeat(playStep, '16n', 0);

  function playStep(time: number): void {
    // As camadas entram e saem no meio do compasso ou na virada dele, nunca atravessadas.
    if (pendingScene && step % (STEPS_PER_BAR / 2) === 0) {
      applyScene(pendingScene, time, LAYER_RAMP_SECONDS);
    }
    const { calm } = SCENE_MIX[scene];
    for (const event of steps[step] ?? []) {
      const { layer } = event;
      const sounding = (layerTargets[layer] ?? 0) > 0 || time < (layerSoundsUntil[layer] ?? 0);
      if (sounding && (event.calm || !calm)) {
        event.play(time);
      }
    }
    step = (step + 1) % LOOP_STEPS;
    unplugSilentLayers();
  }

  /** Camada desligada sai do grafo: silêncio de verdade e nenhum oscilador rodando à toa. */
  function plugLayer(layer: Layer): void {
    if (!layerPlugged[layer]) {
      layerPlugged[layer] = true;
      layerGains[layer].connect(musicFilter);
    }
  }

  function unplugSilentLayers(): void {
    for (const layer of LAYERS) {
      if (
        layerPlugged[layer] &&
        layerTargets[layer] === 0 &&
        context.currentTime > (layerSoundsUntil[layer] ?? 0)
      ) {
        layerPlugged[layer] = false;
        layerGains[layer].disconnect(musicFilter);
      }
    }
  }

  /** Os efeitos também só ficam no grafo enquanto soam: parados, não gastam nada. */
  function plugEffects(until: number): void {
    effectsUntil = Math.max(effectsUntil, until);
    if (!effectsPlugged) {
      effectsPlugged = true;
      effectsBus.connect(master);
      effectsBus.connect(effectsReverbSend);
    }
    if (!context.isOffline) {
      clearTimeout(effectsTimer);
      effectsTimer = setTimeout(unplugEffects, (effectsUntil - context.currentTime) * 1000);
    }
  }

  function unplugEffects(): void {
    const left = effectsUntil - context.currentTime;
    if (left > 0) {
      // O contexto ficou parado no meio do efeito (aba escondida): espera o resto dele.
      effectsTimer = setTimeout(unplugEffects, Math.max(left, 1) * 1000);
      return;
    }
    effectsPlugged = false;
    effectsBus.disconnect();
  }

  function applyScene(next: MusicScene, time: number, ramp: number): void {
    scene = next;
    pendingScene = null;
    const mix = SCENE_MIX[next];
    const levels = mix.layers;
    for (const layer of LAYERS) {
      const level = levels[layer];
      if (level > 0) {
        plugLayer(layer);
      } else if ((layerTargets[layer] ?? 0) > 0) {
        layerSoundsUntil[layer] = time + ramp;
      }
      layerTargets[layer] = level;
      glide(layerGains[layer].gain, level, ramp, time);
    }
    glide(sceneGain.gain, mix.musicGain, ramp, time);
    glide(musicFilter.frequency, mix.filterHz, ramp, time);
  }

  /** Agora mesmo, sem a antecedência do relógio musical; na medição offline, o tempo já escrito. */
  const instant = (): number => (context.isOffline ? context.now() : context.currentTime);
  const audible = (): boolean => !disposed && !muted && !hidden;
  const musicPlaying = (): boolean => audible() && musicStarted && !musicMuted;

  function wakeContext(): void {
    // Direto no contexto nativo: no iOS o estado pode ser "interrupted", que o Tone não conhece.
    const raw = context.rawContext as Partial<AudioContext>;
    raw.resume?.().catch(noop);
  }

  function setClock(source: 'timeout' | 'offline'): void {
    if (context instanceof Context) {
      context.clockSource = source;
    }
  }

  /** Leva transporte, relógio e volume geral ao que mudo, aba e música desligada pedem. */
  function refresh(): void {
    clearTimeout(suspendTimer);
    clearTimeout(musicTimer);
    if (audible()) {
      wakeContext();
      glide(master.gain, MASTER_GAIN, FADE_SECONDS, instant());
      glide(musicSwitch.gain, musicMuted ? 0 : 1, MUSIC_MUTE_FADE_SECONDS, instant());
      if (musicPlaying()) {
        setClock('timeout');
        if (transport.state !== 'started') {
          transport.start(context.isOffline ? 0 : context.now());
        }
      } else {
        musicTimer = setTimeout(stopTransport, MUSIC_MUTE_FADE_SECONDS * 1000);
      }
      return;
    }
    glide(master.gain, 0, FADE_SECONDS, instant());
    stopTransport();
    suspendTimer = setTimeout(() => {
      const raw = context.rawContext as Partial<AudioContext>;
      raw.suspend?.().catch(noop);
    }, FADE_SECONDS * 2500);
  }

  function stopTransport(): void {
    if (transport.state === 'started') {
      transport.pause(context.now());
    }
    setClock('offline');
  }

  return {
    get state(): NativeAudioState {
      return context.state;
    },

    startMusic(next: MusicScene): void {
      if (disposed) {
        return;
      }
      if (musicStarted) {
        this.setScene(next);
      } else {
        musicStarted = true;
        applyScene(next, instant(), 0.35);
      }
      refresh();
    },

    setScene(next: MusicScene): void {
      if (disposed || next === (pendingScene ?? scene)) {
        return;
      }
      if (next === scene) {
        pendingScene = null;
      } else if (next === 'checkout' || !musicPlaying()) {
        // A hora de pagar pede calma já; e sem música tocando não há compasso para esperar.
        applyScene(next, instant(), LAYER_RAMP_SECONDS);
      } else {
        pendingScene = next;
      }
    },

    setMuted(next: boolean): void {
      if (muted !== next) {
        muted = next;
        refresh();
      }
    },

    setMusicMuted(next: boolean): void {
      if (musicMuted !== next) {
        musicMuted = next;
        refresh();
      }
    },

    setHidden(next: boolean): void {
      if (hidden !== next) {
        hidden = next;
        refresh();
      }
    },

    resume(): void {
      if (audible()) {
        wakeContext();
      }
    },

    playNotes(notes: readonly EffectNote[]): void {
      if (!audible() || notes.length === 0) {
        return;
      }
      const start = instant() + NOW_MARGIN_SECONDS;
      plugEffects(start + Math.max(...notes.map(({ at, duration }) => at + duration)) + 1);
      for (const note of notes) {
        effectBanks[note.voice].play(
          toFrequencies(note.notes),
          start + note.at,
          note.duration,
          note.velocity,
        );
      }
    },

    duckMusic(durationSeconds: number): void {
      const now = instant();
      // Um segundo pedido durante o primeiro só estica a pausa.
      if (now >= duckedUntil) {
        glide(duckGain.gain, LEVEL_UP_DUCK_GAIN, DUCK_ATTACK_SECONDS, now);
      }
      duckedUntil = now + durationSeconds;
      duckGain.gain.cancelScheduledValues(now + DUCK_ATTACK_SECONDS + 0.001);
      duckGain.gain.setValueAtTime(LEVEL_UP_DUCK_GAIN, duckedUntil);
      duckGain.gain.linearRampToValueAtTime(1, duckedUntil + DUCK_RELEASE_SECONDS);
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      clearTimeout(suspendTimer);
      clearTimeout(musicTimer);
      clearTimeout(effectsTimer);
      transport.stop();
      transport.cancel(0);
      for (const bank of [celesta, pad, bass, arp, kick, strings, brass, bells]) {
        bank.stop();
      }
      for (const bank of Object.values(effectBanks)) {
        bank.stop();
      }
      snare.stop();
      hihat.stop();
      noise.stop();
      stopChorus();
      reverb.disconnect();
      if (context instanceof Context) {
        // Fecha o contexto nativo e, com ele, todo o resto do grafo.
        context.dispose();
      }
    },
  };
}

/** Coro sutil: duas cópias atrasadas que oscilam em sentidos opostos, uma em cada lado. */
function connectChorus(context: BaseContext, input: Filter, output: Gain): () => void {
  input.connect(output);
  const lfo = context.createOscillator();
  lfo.frequency.value = 0.55;
  const sides = context.createChannelMerger(2);
  const wet = context.createGain();
  wet.gain.value = 0.32;
  for (const side of [0, 1]) {
    const delay = context.createDelay(0.05);
    delay.delayTime.value = side === 0 ? 0.011 : 0.016;
    const depth = context.createGain();
    depth.gain.value = side === 0 ? 0.0016 : -0.0016;
    lfo.connect(depth);
    depth.connect(delay.delayTime);
    connect(input, delay);
    delay.connect(sides, 0, side);
  }
  sides.connect(wet);
  connect(wet, output);
  lfo.start();
  return () => {
    lfo.stop();
  };
}

type Fader = Gain['gain'] | Filter['frequency'];

/** Leva um controle ao valor pedido a partir de onde ele estiver, sem degrau. */
function glide(param: Fader, value: number, seconds: number, time: number): void {
  if (seconds > 0 && 'cancelAndHoldAtTime' in AudioParam.prototype) {
    param.rampTo(value, seconds, time);
    return;
  }
  // O Firefox não tem `cancelAndHoldAtTime`, de que o `rampTo` do Tone precisa em alguns casos.
  const current = Number(param.getValueAtTime(time));
  param.cancelScheduledValues(time);
  if (seconds > 0) {
    param.setValueAtTime(current, time);
    param.linearRampToValueAtTime(value, time + seconds);
  } else {
    param.setValueAtTime(value, time);
  }
}

function toFrequencies(notes: string | readonly string[]): readonly number[] {
  return (typeof notes === 'string' ? [notes] : notes).map(noteToHz);
}

function noop(): void {
  // Sem efeito, de propósito.
}
