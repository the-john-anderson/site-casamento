import { type PixelRows } from '../../../shared/art/pixel-art';
import { INK_INDEX, type InkName } from './inks';

/** Limiares do pontilhado 4x4 (Bayer), de 0 a 1. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (step) => (step + 0.5) / 16,
);

/** `true` se o pixel acende em um pontilhado com esta densidade. */
export function dithered(x: number, y: number, density: number): boolean {
  return density > (BAYER[(y & 3) * 4 + (x & 3)] ?? 0);
}

/** Letra da legenda para cada cor usada em um desenho feito de linhas de texto. */
export type InkKey = Readonly<Record<string, InkName>>;

/**
 * Imagem de cores indexadas, desenhada em memória. Pintar aqui custa uma escrita por pixel, muito
 * menos que um `fillRect` no canvas, e a mesma imagem vira dia, pôr do sol e noite trocando a paleta.
 */
export class Pixmap {
  readonly data: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8Array(width * height);
  }

  at(x: number, y: number): number {
    return x >= 0 && y >= 0 && x < this.width && y < this.height
      ? (this.data[y * this.width + x] ?? 0)
      : 0;
  }

  /** Retângulo. Sem altura, uma linha; o que sai da imagem é cortado. */
  rect(ink: InkName, x: number, y: number, width: number, height = 1): void {
    this.fillRect(INK_INDEX[ink], x, y, width, height);
  }

  clear(x: number, y: number, width: number, height: number): void {
    this.fillRect(0, x, y, width, height);
  }

  dot(ink: InkName, x: number, y: number): void {
    this.fillRect(INK_INDEX[ink], x, y, 1, 1);
  }

  column(ink: InkName, x: number, y: number, height: number): void {
    this.fillRect(INK_INDEX[ink], x, y, 1, height);
  }

  /** Retângulo com contorno de 1 pixel, já contado no tamanho. */
  box(edge: InkName, fill: InkName, x: number, y: number, width: number, height: number): void {
    this.rect(edge, x, y, width, height);
    this.rect(fill, x + 1, y + 1, width - 2, height - 2);
  }

  /** Elipse cheia, centrada entre pixels: `width` e `height` podem ser pares. */
  disc(ink: InkName, x: number, y: number, width: number, height = width): void {
    const rx = width / 2;
    const ry = height / 2;
    for (let row = 0; row < height; row += 1) {
      const slope = (row + 0.5 - ry) / ry;
      const half = Math.round(rx * Math.sqrt(1 - slope * slope));
      const left = Math.round(x + rx - half);
      this.rect(ink, left, y + row, Math.round(x + rx + half) - left);
    }
  }

  /** Pontilhado sobre uma área. */
  dither(ink: InkName, x: number, y: number, width: number, height: number, density: number): void {
    for (let row = y; row < y + height; row += 1) {
      for (let column = x; column < x + width; column += 1) {
        if (dithered(column, row, density)) {
          this.dot(ink, column, row);
        }
      }
    }
  }

  /** Reta de um pixel de espessura (Bresenham). */
  line(ink: InkName, x0: number, y0: number, x1: number, y1: number): void {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let step = 0; step <= steps; step += 1) {
      this.dot(
        ink,
        Math.round(x0 + ((x1 - x0) * step) / steps),
        Math.round(y0 + ((y1 - y0) * step) / steps),
      );
    }
  }

  /** Desenho em linhas de texto, como os dos noivos. `.` é transparente. */
  rows(rows: PixelRows, key: InkKey, x: number, y: number): void {
    rows.forEach((row, dy) => {
      Array.from(row).forEach((char, dx) => {
        const ink = key[char];
        if (ink !== undefined) {
          this.dot(ink, x + dx, y + dy);
        } else if (char !== '.') {
          throw new Error(`Cor "${char}" fora da legenda, na linha ${dy}.`);
        }
      });
    });
  }

  /** Copia outra imagem por cima, respeitando o transparente. */
  stamp(source: Pixmap, x: number, y: number, mirrored = false): void {
    for (let row = 0; row < source.height; row += 1) {
      for (let column = 0; column < source.width; column += 1) {
        const ink = source.at(mirrored ? source.width - 1 - column : column, row);
        if (ink !== 0) {
          this.fillRect(ink, x + column, y + row, 1, 1);
        }
      }
    }
  }

  /** Contorna o que já está desenhado, usando os pixels vazios em volta. */
  outline(ink: InkName): void {
    const before = this.data.slice();
    const filled = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < this.width && y < this.height && before[y * this.width + x] !== 0;
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        if (
          !filled(x, y) &&
          (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1))
        ) {
          this.dot(ink, x, y);
        }
      }
    }
  }

  private fillRect(value: number, x: number, y: number, width: number, height: number): void {
    const left = Math.max(x, 0);
    const right = Math.min(x + width, this.width);
    const bottom = Math.min(y + height, this.height);
    if (left < right) {
      for (let row = Math.max(y, 0); row < bottom; row += 1) {
        this.data.fill(value, row * this.width + left, row * this.width + right);
      }
    }
  }
}

/** Prepara uma imagem do tamanho pedido e a devolve desenhada. */
export function drawn(width: number, height: number, draw: (map: Pixmap) => void): Pixmap {
  const map = new Pixmap(width, height);
  draw(map);
  return map;
}

/** Sorteio que dá sempre o mesmo resultado: a cidade nasce igual em toda visita e em todo teste. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
