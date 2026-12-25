/**
 * Desenho em pixels: um texto por linha e um caractere por pixel. `.` é transparente e os outros
 * caracteres são chaves da paleta. Todas as linhas têm o mesmo comprimento.
 */
export type PixelRows = readonly string[];
export type Palette = Readonly<Record<string, string>>;

/** Todos os pixels de uma cor em um `<path>` só. */
export interface PixelLayer {
  readonly color: string;
  readonly d: string;
}

interface PixelRun {
  readonly x: number;
  readonly y: number;
  readonly length: number;
  readonly color: string;
}

/** Para SVG: use dentro de um `viewBox` do tamanho do desenho, com `shape-rendering="crispEdges"`. */
export function toLayers(rows: PixelRows, palette: Palette): readonly PixelLayer[] {
  const paths = new Map<string, string>();
  for (const { x, y, length, color } of pixelRuns(rows, palette)) {
    paths.set(color, `${paths.get(color) ?? ''}M${x} ${y}h${length}v1H${x}z`);
  }
  return Array.from(paths, ([color, d]) => ({ color, d }));
}

/** Para canvas: pinta uma vez em um canvas fora da tela e depois só carimba com `drawImage`. */
export function paintPixels(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  rows: PixelRows,
  palette: Palette,
  left = 0,
  top = 0,
): void {
  for (const { x, y, length, color } of pixelRuns(rows, palette)) {
    context.fillStyle = color;
    context.fillRect(left + x, top + y, length, 1);
  }
}

/** Só os pixels que mudam de um quadro para o outro: uma piscada por cima, sem desenhar tudo de novo. */
export function changedPixels(from: PixelRows, to: PixelRows): PixelRows {
  return to.map((row, y) =>
    row.replace(/./g, (color, x: number) => (color === from[y]?.charAt(x) ? '.' : color)),
  );
}

function* pixelRuns(rows: PixelRows, palette: Palette): Generator<PixelRun> {
  for (const [y, row] of rows.entries()) {
    for (const { 0: run, index: x } of row.matchAll(/([^.])\1*/g)) {
      const color = palette[run.charAt(0)];
      if (color === undefined) {
        throw new Error(`Cor "${run.charAt(0)}" fora da paleta, na linha ${y}.`);
      }
      yield { x, y, length: run.length, color };
    }
  }
}
