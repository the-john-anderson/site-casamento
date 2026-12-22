/** Contas puras do scroll-world: nada aqui toca no DOM. */

/** Fim da rolagem reservado para o altar parado, com o título na tela. */
const HOLD = 0.14;
/** A partir deste ponto do terceiro ato o título aparece. */
const REVEAL_AT = 0.3;

export interface FrameRange {
  readonly start: number;
  readonly end: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** 0 quando o palco gruda no topo, 1 quando a trilha de rolagem acaba. */
export function scrollProgress(scrolled: number, distance: number): number {
  return distance <= 0 ? 0 : clamp(scrolled / distance, 0, 1);
}

/** Frame fracionário para um progresso; o último fica parado durante o HOLD. */
export function frameAt(progress: number, frameCount: number): number {
  return clamp(progress / (1 - HOLD), 0, 1) * Math.max(frameCount - 1, 0);
}

/** Aproximação exponencial que dá o mesmo resultado a 60 ou 120 Hz. */
export function approach(
  current: number,
  target: number,
  deltaMs: number,
  timeConstantMs: number,
  epsilon: number,
): number {
  const next = target + (current - target) * Math.exp(-Math.max(deltaMs, 0) / timeConstantMs);
  return Math.abs(target - next) <= epsilon ? target : next;
}

/** Quanto do ato já passou, de 0 a 1. */
export function actFill(frame: number, act: FrameRange): number {
  return clamp((frame - act.start) / Math.max(act.end - act.start, 1), 0, 1);
}

/** Índice do ato cuja legenda aparece, ou -1 na pausa antes de o título surgir. */
export function captionAt(frame: number, acts: readonly FrameRange[]): number {
  const index = acts.findLastIndex((act) => frame >= act.start - 0.5);
  const act = acts[index];
  if (!act) {
    return 0;
  }
  const isLast = index === acts.length - 1;
  return isLast && actFill(frame, act) < REVEAL_AT ? -1 : index;
}

/**
 * Do grosso ao fino: primeiro frames espalhados pela história inteira, depois os buracos.
 * Com `stride` maior que 1 (Economia de dados), para no nível em que os vãos têm esse tamanho.
 */
export function loadOrder(frameCount: number, stride = 1): number[] {
  if (frameCount <= 0) {
    return [];
  }
  const last = frameCount - 1;
  const seen = new Set([0, last]);
  for (let step = 16; step >= Math.max(stride, 1); step /= 2) {
    for (let index = step; index < last; index += step) {
      seen.add(index);
    }
  }
  return [...seen];
}

/** O mais próximo entre os disponíveis; no empate, o anterior. */
export function nearest(target: number, available: Iterable<number>): number | null {
  let best: number | null = null;
  for (const index of available) {
    const gap = best === null ? Infinity : Math.abs(best - target);
    const candidate = Math.abs(index - target);
    if (candidate < gap || (candidate === gap && best !== null && index < best)) {
      best = index;
    }
  }
  return best;
}

/** Recorte da origem que cobre o destino sem distorcer, sempre centrado na zona segura. */
export function coverSource(
  source: { readonly width: number; readonly height: number },
  target: { readonly width: number; readonly height: number },
): Rect {
  const scale = Math.max(target.width / source.width, target.height / source.height);
  const width = target.width / scale;
  const height = target.height / scale;
  return { x: (source.width - width) / 2, y: (source.height - height) / 2, width, height };
}
