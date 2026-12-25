import { clamp, mixColors, parseHex, type Rgb } from './color';
import { dithered } from './pixmap';

/** Cores do zênite ao horizonte, sempre na mesma quantidade. */
type SkyColors = readonly Rgb[];

interface SkyMoment {
  /** Progresso da história em que o céu tem exatamente estas cores. */
  readonly at: number;
  readonly colors: SkyColors;
}

function moment(at: number, ...colors: readonly string[]): SkyMoment {
  return { at, colors: colors.map(parseHex) };
}

/** Do azul de meio-dia à noite da festa, passando pela hora dourada para o meio do caminho não ficar cinza. */
const MOMENTS: readonly SkyMoment[] = [
  moment(0, '#2583e4', '#3d9df0', '#5cbaf8', '#8ad4fc', '#c4edff'),
  moment(0.33, '#2583e4', '#3d9df0', '#5cbaf8', '#8ad4fc', '#c4edff'),
  moment(0.38, '#3f78d8', '#6f9fe8', '#a9bdea', '#f2cdb6', '#ffe2a0'),
  moment(0.425, '#4a4fa8', '#8b62b4', '#d97fa0', '#ff9f74', '#ffd070'),
  moment(0.4675, '#2b1b5a', '#6a3390', '#bd4a82', '#f5745a', '#ffbc55'),
  moment(0.6, '#241650', '#542a80', '#a8407e', '#ee6a5c', '#ffb052'),
  moment(0.68, '#1d1446', '#41246f', '#8a387c', '#dc5f66', '#ff9e58'),
  moment(0.75, '#171138', '#2a1d5a', '#55296f', '#8f3f78', '#c65c72'),
  moment(0.8175, '#120e2c', '#1b1645', '#2b1f58', '#42296c', '#60377c'),
  moment(1, '#120e2c', '#1b1645', '#2b1f58', '#42296c', '#60377c'),
];

export function skyColors(progress: number): SkyColors {
  const next = MOMENTS.find(({ at }) => at >= progress) ?? MOMENTS.at(-1);
  const previous = MOMENTS.findLast(({ at }) => at <= progress) ?? MOMENTS[0];
  if (!next || !previous || next === previous) {
    return next?.colors ?? [];
  }
  const ratio = (progress - previous.at) / (next.at - previous.at);
  return previous.colors.map((color, index) =>
    mixColors(color, next.colors[index] ?? color, ratio),
  );
}

/** Altura das faixas de cor chapada; entre uma e outra há um pontilhado. */
const BAND = 7;
/** O pontilhado se repete a cada 4 pixels: basta pintar uma tira desta largura e repeti-la. */
export const SKY_TILE = 4;

/** Cor de um ponto da rampa: 0 é o zênite e 1, o horizonte. */
function rampAt(colors: SkyColors, position: number): Rgb {
  const place = clamp(position) * (colors.length - 1);
  const index = Math.min(Math.floor(place), colors.length - 2);
  const from = colors[index] ?? [0, 0, 0];
  return mixColors(from, colors[index + 1] ?? from, place - index);
}

/**
 * Pinta a tira do céu em faixas com pontilhado entre elas, como num jogo de paleta curta. `pixels`
 * são os bytes de um ImageData de `SKY_TILE` por `height`.
 */
export function paintSky(pixels: Uint8ClampedArray, height: number, colors: SkyColors): void {
  const bands = Math.max(Math.round(height / BAND), 2);
  const palette = Array.from({ length: bands }, (_, band) => rampAt(colors, band / (bands - 1)));
  for (let y = 0; y < height; y += 1) {
    const place = ((y + 0.5) / height) * bands - 0.5;
    const band = Math.floor(place);
    // Metade da faixa é chapada; a outra metade se mistura com a vizinha.
    const density = clamp((place - band - 0.25) * 2);
    for (let x = 0; x < SKY_TILE; x += 1) {
      const index = clamp(band + (dithered(x, y, density) ? 1 : 0), 0, bands - 1);
      const [red, green, blue] = palette[index] ?? [0, 0, 0];
      const offset = (y * SKY_TILE + x) * 4;
      pixels[offset] = red;
      pixels[offset + 1] = green;
      pixels[offset + 2] = blue;
      pixels[offset + 3] = 255;
    }
  }
}
