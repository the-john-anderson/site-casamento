import { type Phase } from '../../core/stage/stage';
import { type JohnPose, type LailaPose, type WalkPose } from '../../shared/art/couple-sprites';
import { SCENE_GAP } from './geometry';
import { clamp } from './world/color';
import { type Light } from './world/inks';

/** Onde começa cada fase da história, de 0 a 1. */
export const PHASE_STARTS = [0, 0.33, 0.68] as const;

export function phaseAt(progress: number): Phase {
  return progress >= PHASE_STARTS[2] ? 3 : progress >= PHASE_STARTS[1] ? 2 : 1;
}

/** Marcos da encenação. Entre eles a cena anda junto com a rolagem. */
export const CUES = {
  /** John e Laila chegam ao centro da praça. */
  meet: 0.125,
  hearts: 0.135,
  holdHands: 0.27,
  leaveSquare: 0.33,
  reachOverlook: 0.465,
  kneel: 0.48,
  surprise: 0.495,
  yes: 0.575,
  leaveOverlook: 0.68,
  reachAltar: 0.815,
  clear: 0.825,
  cheer: 0.88,
} as const;

/** Momentos congelados usados em `prefers-reduced-motion` (sem passada nem partículas). */
export const STILL_PROGRESS: Readonly<Record<Phase, number>> = {
  1: 0.22,
  2: 0.6,
  3: 0.94,
};

/** Começo de cada fala, na ordem em que aparecem na tela. A última é o título. */
export const LINE_STARTS = [0, 0.13, 0.225, 0.33, 0.4675, 0.57, 0.68, CUES.clear] as const;

/** Progresso ideal em que cada cena descansa quando o convidado avança ou volta passo a passo. */
export const BEAT_TARGETS = [0, 0.18, 0.29, 0.42, 0.525, 0.62, 0.76, 1] as const;

/** Índice do título em `LINE_STARTS`. */
export const FINALE_LINE = LINE_STARTS.length - 1;

export function lineAt(progress: number): number {
  const index = LINE_STARTS.findLastIndex((start) => progress >= start);
  return Math.max(0, index);
}

/** Converte a rolagem atual em progresso `0..1` usando métricas já cacheadas. */
export function progressFromScroll(scrollY: number, trackTop: number, travel: number): number {
  return travel <= 0 ? 0 : clamp((scrollY - trackTop) / travel);
}

/** `true` quando há partículas ativas no ar (poeira dourada no pedido ou confete e fogos no altar). */
export function hasParticles(progress: number): boolean {
  return (progress >= CUES.kneel && progress < CUES.leaveOverlook) || progress >= 0.8;
}

/** Quanto do trecho já passou, de 0 a 1. */
export function ramp(progress: number, from: number, to: number): number {
  return clamp((progress - from) / (to - from));
}

/** Posição da câmera no chão: 0 na praça, `SCENE_GAP` no mirante e o dobro no altar. */
export function cameraAt(progress: number): number {
  return (
    SCENE_GAP *
    (ramp(progress, CUES.leaveSquare, CUES.reachOverlook) +
      ramp(progress, CUES.leaveOverlook, CUES.reachAltar))
  );
}

export interface LightMix {
  readonly from: Light;
  readonly to: Light;
  /** 0 é só `from` e 1, só `to`. */
  readonly ratio: number;
}

export function lightAt(progress: number): LightMix {
  return progress < CUES.yes
    ? { from: 'day', to: 'dusk', ratio: ramp(progress, 0.34, 0.46) }
    : { from: 'dusk', to: 'night', ratio: ramp(progress, 0.66, 0.8) };
}

export interface Actor<Pose> {
  /** Meio do corpo, medido do centro da tela. */
  readonly x: number;
  readonly pose: Pose;
  /** Virado para o outro lado: só a Laila, quando os dois andam juntos para a direita. */
  readonly mirrored: boolean;
}

export interface Couple {
  readonly john: Actor<JohnPose>;
  readonly laila: Actor<LailaPose>;
}

/** Distância do corpo ao centro quando estão lado a lado: os quadros de 32 encostam no meio. */
const SIDE = 16;
/** Pixels de chão por quadro da passada. */
const STRIDE = 7;
const WALK: readonly WalkPose[] = ['walk-1', 'walk-2', 'walk-3', 'walk-4'];

function walkPose(distance: number): WalkPose {
  return WALK[Math.floor(Math.max(distance, 0) / STRIDE) % WALK.length] ?? 'walk-1';
}

/** De onde cada um sai na praça: na beira da tela, seja ela de celular ou de monitor. */
export function startDistance(viewWidth: number): number {
  return Math.min(Math.max(viewWidth / 2 - 20, 40), 150);
}

export function coupleAt(progress: number, viewWidth: number): Couple {
  if (progress < CUES.meet) {
    const start = startDistance(viewWidth);
    const walked = (start - SIDE) * ramp(progress, 0, CUES.meet);
    const pose = walkPose(walked);
    return {
      john: { x: walked - start, pose, mirrored: false },
      laila: { x: start - walked, pose, mirrored: false },
    };
  }
  const isWalking =
    (progress >= CUES.leaveSquare && progress < CUES.reachOverlook) ||
    (progress >= CUES.leaveOverlook && progress < CUES.reachAltar);
  if (isWalking) {
    const pose = walkPose(cameraAt(progress) % SCENE_GAP);
    return {
      john: { x: -SIDE, pose, mirrored: false },
      laila: { x: SIDE, pose, mirrored: true },
    };
  }
  const [john, laila] = standingPoses(progress);
  return {
    john: { x: -SIDE, pose: john, mirrored: false },
    laila: { x: SIDE, pose: laila, mirrored: false },
  };
}

function standingPoses(progress: number): readonly [JohnPose, LailaPose] {
  if (progress < CUES.leaveSquare) {
    return progress < CUES.holdHands ? ['front', 'front'] : ['hold', 'hold'];
  }
  if (progress < CUES.leaveOverlook) {
    if (progress < CUES.kneel) {
      return ['front', 'front'];
    }
    return [
      'kneel',
      progress < CUES.surprise ? 'front' : progress < CUES.yes ? 'surprised' : 'cheer',
    ];
  }
  return progress < CUES.cheer ? ['hold', 'hold'] : ['cheer', 'cheer'];
}
