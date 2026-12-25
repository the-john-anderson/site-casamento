import data from './couple-sprites.json';
import { type Palette, type PixelRows } from './pixel-art';

/**
 * John e Laila em pixel art: a única fonte dos noivos em todo o site (história, tela PRESS START,
 * pagamento confirmado e og-image). Todo quadro tem 32x48 e os pés na última linha. John (1,74 m)
 * ocupa as 48 linhas e Laila (1,61 m) começa 4 abaixo. Ele anda para a direita e ela, para a
 * esquerda. Os quadros e a paleta vivem em `couple-sprites.json` para que o gerador de imagem em
 * Python leia exatamente a mesma arte.
 */
export const COUPLE_FRAME = { width: 32, height: 48 } as const;

export type WalkPose = 'walk-1' | 'walk-2' | 'walk-3' | 'walk-4';
/** `hold`: de mãos dadas. Lado a lado, o braço de um encosta no do outro na borda do quadro. */
export type JohnPose = WalkPose | 'front' | 'blink' | 'hold' | 'hold-blink' | 'kneel' | 'cheer';
export type LailaPose =
  WalkPose | 'front' | 'blink' | 'hold' | 'hold-blink' | 'surprised' | 'cheer';

export const COUPLE_PALETTE: Palette = data.palette;

export const JOHN: Readonly<Record<JohnPose, PixelRows>> = data.john;

export const LAILA: Readonly<Record<LailaPose, PixelRows>> = data.laila;
