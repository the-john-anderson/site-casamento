import { WORLD } from '../../../shared/art/world-palette';
import { createSheet } from './bake';
import { dithered } from './pixmap';

/** Luzes e véus semitransparentes, desenhados uma vez e depois só carimbados. */
type Brush = CanvasRenderingContext2D;

function sheetOf(width: number, height: number, draw: (brush: Brush) => void): HTMLCanvasElement {
  const sheet = createSheet(width, height);
  const brush = sheet.getContext('2d');
  if (brush) {
    draw(brush);
  }
  return sheet;
}

function disc(brush: Brush, x: number, y: number, radius: number, alpha: number): void {
  brush.globalAlpha = alpha;
  for (let row = -radius; row < radius; row += 1) {
    const half = Math.round(Math.sqrt(radius * radius - (row + 0.5) ** 2));
    brush.fillRect(x - half, y + row, half * 2, 1);
  }
}

/** Halo de lanterna em anéis de pixels, sem desfoque. O centro é o meio da imagem. */
export function bakeHalo(core: string, outer: string, radius: number): HTMLCanvasElement {
  return sheetOf(radius * 2, radius * 2, (brush) => {
    brush.fillStyle = outer;
    disc(brush, radius, radius, radius, 0.09);
    disc(brush, radius, radius, Math.round(radius * 0.68), 0.16);
    brush.fillStyle = core;
    disc(brush, radius, radius, Math.round(radius * 0.36), 0.25);
  });
}

export const SUN_RADIUS = 30;

export function bakeSun(): HTMLCanvasElement {
  return sheetOf(SUN_RADIUS * 2, SUN_RADIUS * 2, (brush) => {
    brush.fillStyle = '#ffd27a';
    disc(brush, SUN_RADIUS, SUN_RADIUS, SUN_RADIUS, 0.22);
    disc(brush, SUN_RADIUS, SUN_RADIUS, 26, 0.35);
    brush.fillStyle = '#ffe9a0';
    disc(brush, SUN_RADIUS, SUN_RADIUS, 21, 1);
    brush.fillStyle = '#fff6cf';
    disc(brush, SUN_RADIUS - 1, SUN_RADIUS - 2, 17, 1);
  });
}

export const SEAM_HEIGHT = 26;

/** Pontilhado que dissolve o piso no índigo do site, onde começa o mural. */
export function bakeSeam(width: number): HTMLCanvasElement {
  return sheetOf(width, SEAM_HEIGHT, (brush) => {
    brush.fillStyle = WORLD.siteIndigo;
    for (let y = 0; y < SEAM_HEIGHT; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (dithered(x, y, (y + 1) / (SEAM_HEIGHT - 6))) {
          brush.fillRect(x, y, 1, 1);
        }
      }
    }
  });
}
