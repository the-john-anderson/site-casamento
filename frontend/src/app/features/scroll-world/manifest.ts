import manifest from '../../../../public/assets/scroll-world/manifest.json';

import { type FrameRange } from './frame-math';

/**
 * O manifesto entra no bundle: a contagem de frames nunca fica diferente da arte publicada no
 * mesmo build, e a página não gasta uma ida à rede para descobri-la.
 */
export const FRAME_COUNT = manifest.frame_count;
export const FRAME_SIZE = { width: manifest.width, height: manifest.height };
export const ACT_RANGES: readonly FrameRange[] = manifest.acts;

export function frameUrl(index: number): string {
  const file = manifest.pattern.replace('{index}', String(index).padStart(manifest.pad, '0'));
  return `/assets/scroll-world/${file}`;
}

/** Frame a uma fração (0 a 1) do ato: escolhe as cenas paradas do movimento reduzido. */
export function frameInAct(act: number, ratio: number): number {
  const range = ACT_RANGES[act] ?? { start: 0, end: 0 };
  return Math.round(range.start + (range.end - range.start) * ratio);
}
