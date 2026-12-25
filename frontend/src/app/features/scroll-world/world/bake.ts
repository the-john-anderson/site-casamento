import { COUPLE_FRAME, COUPLE_PALETTE } from '../../../shared/art/couple-sprites';
import { paintPixels, type PixelRows } from '../../../shared/art/pixel-art';
import { inkTable, type Light } from './inks';
import { type Pixmap } from './pixmap';

export function createSheet(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Um desenho pronto para carimbar, com um canvas fora da tela para cada luz. Cada canvas nasce uma vez
 * só, no primeiro uso: a abertura da página paga apenas o dia, e a noite é assada nas horas vagas.
 */
export class Stamp {
  readonly width: number;
  readonly height: number;
  private readonly sheets = new Map<Light, HTMLCanvasElement>();

  constructor(private readonly map: Pixmap) {
    this.width = map.width;
    this.height = map.height;
  }

  sheet(light: Light): HTMLCanvasElement {
    let sheet = this.sheets.get(light);
    if (!sheet) {
      sheet = this.bake(light);
      this.sheets.set(light, sheet);
    }
    return sheet;
  }

  private bake(light: Light): HTMLCanvasElement {
    const canvas = createSheet(this.width, this.height);
    const context = canvas.getContext('2d');
    if (context) {
      const image = context.createImageData(this.width, this.height);
      const pixels = new Uint32Array(image.data.buffer);
      const table = inkTable(light);
      this.map.data.forEach((ink, index) => {
        pixels[index] = table[ink] ?? 0;
      });
      context.putImageData(image, 0, 0);
    }
    return canvas;
  }
}

/** Quadros de um dos noivos, na posição original e espelhada. Também nascem no primeiro uso. */
export class ActorArt<Pose extends string> {
  private readonly sheets = new Map<string, HTMLCanvasElement>();

  constructor(private readonly poses: Readonly<Record<Pose, PixelRows>>) {}

  sheet(pose: Pose, mirrored: boolean): HTMLCanvasElement {
    const key = `${pose}:${mirrored}`;
    let sheet = this.sheets.get(key);
    if (!sheet) {
      sheet = this.bake(pose, mirrored);
      this.sheets.set(key, sheet);
    }
    return sheet;
  }

  /** Uma tarefa por quadro, para quem quer assar tudo aos poucos. */
  tasks(): (() => void)[] {
    return (Object.keys(this.poses) as Pose[]).map((pose) => () => this.sheet(pose, false));
  }

  private bake(pose: Pose, mirrored: boolean): HTMLCanvasElement {
    const { width, height } = COUPLE_FRAME;
    const canvas = createSheet(width, height);
    const context = canvas.getContext('2d');
    if (context) {
      if (mirrored) {
        context.translate(width, 0);
        context.scale(-1, 1);
      }
      paintPixels(context, this.poses[pose], COUPLE_PALETTE);
    }
    return canvas;
  }
}
