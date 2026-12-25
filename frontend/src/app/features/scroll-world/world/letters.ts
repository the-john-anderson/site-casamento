import { type InkName } from './inks';
import { type Pixmap } from './pixmap';

/** Letras de 5 pixels de altura para as placas da cidade. Só as que as placas usam. */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: ['.##.', '#..#', '####', '#..#', '#..#'],
  C: ['.###', '#...', '#...', '#...', '.###'],
  D: ['###.', '#..#', '#..#', '#..#', '###.'],
  É: ['####', '#...', '###.', '#...', '####'],
  F: ['####', '#...', '###.', '#...', '#...'],
  H: ['#..#', '#..#', '####', '#..#', '#..#'],
  I: ['#', '#', '#', '#', '#'],
  J: ['..##', '...#', '...#', '#..#', '.##.'],
  L: ['#...', '#...', '#...', '#...', '####'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
  N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  O: ['.##.', '#..#', '#..#', '#..#', '.##.'],
  S: ['.###', '#...', '.##.', '...#', '###.'],
  V: ['#...#', '#...#', '#...#', '.#.#.', '..#..'],
  '♥': ['.#.#.', '#####', '#####', '.###.', '..#..'],
  ' ': ['..', '..', '..', '..', '..'],
};
const ACCENT = 'É';

function glyph(char: string): readonly string[] {
  const rows = GLYPHS[char];
  if (!rows) {
    throw new Error(`A letra "${char}" ainda não foi desenhada.`);
  }
  return rows;
}

export function textWidth(text: string): number {
  return Array.from(text).reduce((width, char) => width + (glyph(char)[0]?.length ?? 0) + 1, -1);
}

export function drawText(map: Pixmap, text: string, x: number, y: number, ink: InkName): void {
  let left = x;
  for (const char of text) {
    const rows = glyph(char);
    rows.forEach((row, dy) => {
      Array.from(row).forEach((pixel, dx) => {
        if (pixel === '#') {
          map.dot(ink, left + dx, y + dy);
        }
      });
    });
    if (char === ACCENT) {
      map.rect(ink, left + 2, y - 2, 2);
    }
    left += (rows[0]?.length ?? 0) + 1;
  }
}

export function drawTextCentered(
  map: Pixmap,
  text: string,
  center: number,
  y: number,
  ink: InkName,
): void {
  drawText(map, text, Math.round(center - textWidth(text) / 2), y, ink);
}
