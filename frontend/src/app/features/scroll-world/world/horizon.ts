import { type InkName } from './inks';
import { drawn, type Pixmap, seeded } from './pixmap';

/** Bolinha de nuvem: canto esquerdo, topo e tamanho. A base da nuvem corta todas na mesma linha. */
type Puff = readonly [x: number, y: number, width: number, height: number];

function cloud(width: number, height: number, puffs: readonly Puff[]): Pixmap {
  return drawn(width, height, (map) => {
    for (const [x, y, w, h] of puffs) {
      map.disc('cloudEdge', x, y, w, h);
    }
    for (const [x, y, w, h] of puffs) {
      map.disc('cloudShade', x + 1, y, w - 2, h - 2);
      map.disc('cloud', x + 1, y, w - 5, h - 6);
    }
    map.rect('cloudShade', 5, height - 3, width - 10, 2);
    map.rect('cloudEdge', 4, height - 1, width - 8);
  });
}

export const CLOUDS = [
  cloud(70, 27, [
    [2, 12, 24, 22],
    [44, 11, 24, 24],
    [14, 3, 30, 34],
    [32, 0, 24, 30],
    [24, 11, 26, 24],
  ]),
  cloud(46, 18, [
    [1, 7, 18, 18],
    [27, 6, 18, 18],
    [10, 0, 24, 26],
    [18, 7, 16, 16],
  ]),
  cloud(28, 10, [
    [0, 3, 13, 12],
    [14, 3, 13, 12],
    [6, 0, 16, 16],
  ]),
] as const;

/** Meia largura do maior enquadramento. O cenário vai de -192 a 192 em volta de cada cena. */
export const HALF_VIEW = 192;
/** A cidade ao longe quase não anda: `x` do desenho = `SKYLINE_LEFT` + posição na tela. */
export const SKYLINE_LEFT = HALF_VIEW;
const SKYLINE_WIDTH = HALF_VIEW * 2 + 72;
const SKYLINE_HEIGHT = 52;

function building(
  map: Pixmap,
  x: number,
  width: number,
  height: number,
  tone: 'farBack' | 'farFront',
  roof: number,
): void {
  const base = map.height;
  const top = base - height;
  map.rect(tone, x, top, width, height);
  map.column(`${tone}Lit`, x, top, height);
  map.rect(`${tone}Lit`, x, top, width);
  if (roof === 1) {
    map.rect(tone, x + 2, top - 3, width - 4, 3);
    map.rect(`${tone}Lit`, x + 2, top - 3, width - 4);
  } else if (roof === 2) {
    map.column(tone, x + Math.floor(width / 2), top - 7, 7);
  } else if (roof === 3) {
    for (let step = 0; step * 2 < width; step += 1) {
      map.rect(tone, x + step, top - step - 1, width - step * 2);
    }
  } else if (roof === 4) {
    map.disc(tone, x, top - Math.floor(width / 3), width, Math.floor(width * 0.7));
  }
}

function litWindows(
  map: Pixmap,
  random: () => number,
  x: number,
  width: number,
  height: number,
  share: number,
): void {
  for (let y = map.height - height + 3; y < map.height - 3; y += 4) {
    for (let column = x + 2; column < x + width - 1; column += 3) {
      if (random() < share) {
        map.column('farWindow', column, y, 2);
      }
    }
  }
}

/** O castelo do altar visto de longe: aparece desde a primeira fase, como o destino da aventura. */
function drawFarCastle(map: Pixmap, center: number): void {
  const base = map.height;
  const tower = (x: number, width: number, height: number): void => {
    map.rect('farFront', x, base - height, width, height);
    map.column('farFrontLit', x, base - height, height);
    for (let step = 0; step * 2 < width + 2; step += 1) {
      map.rect('farFront', x - 1 + step, base - height - step * 2 - 2, width + 2 - step * 2, 2);
    }
    map.column('farWindow', x + Math.floor(width / 2), base - height + 4, 3);
  };
  map.rect('farFront', center - 14, base - 14, 29, 14);
  map.rect('farFrontLit', center - 14, base - 14, 29);
  tower(center - 16, 6, 18);
  tower(center + 11, 6, 18);
  tower(center - 4, 9, 26);
  map.rect('farWindow', center - 1, base - 7, 3, 7);
}

/** Roda-gigante do parque, com uma lâmpada em cada cabine. */
function drawWheel(map: Pixmap, center: number): void {
  const middle = map.height - 21;
  for (let spoke = 0; spoke < 12; spoke += 1) {
    const angle = (spoke * Math.PI) / 6;
    const x = Math.round(center + Math.cos(angle) * 16);
    const y = Math.round(middle + Math.sin(angle) * 16);
    map.line('farFront', center, middle, x, y);
  }
  for (let step = 0; step < 96; step += 1) {
    const angle = (step * Math.PI) / 48;
    map.dot(
      'farFront',
      Math.round(center + Math.cos(angle) * 16),
      Math.round(middle + Math.sin(angle) * 16),
    );
  }
  for (let cabin = 0; cabin < 12; cabin += 1) {
    const angle = (cabin * Math.PI) / 6;
    map.rect(
      'farWindow',
      Math.round(center + Math.cos(angle) * 16),
      Math.round(middle + Math.sin(angle) * 16),
      2,
      2,
    );
  }
  map.line('farFront', center, middle, center - 9, map.height);
  map.line('farFront', center, middle, center + 9, map.height);
}

export const SKYLINE = drawn(SKYLINE_WIDTH, SKYLINE_HEIGHT, (map) => {
  const random = seeded(1994);
  /** Perto do sol poente os prédios baixam, para ele aparecer inteiro. */
  const ceiling = (x: number): number => {
    const fromSun = Math.abs(x - (SKYLINE_LEFT + 24));
    return Math.min(1, 0.26 + Math.max(0, fromSun - 26) / 70);
  };
  for (let x = -4; x < SKYLINE_WIDTH;) {
    const width = 9 + Math.floor(random() * 13);
    const height = Math.round((18 + random() * 26) * ceiling(x + width / 2));
    building(map, x, width, height, 'farBack', Math.floor(random() * 5));
    litWindows(map, random, x, width, height, 0.3);
    x += width - 1;
  }
  drawWheel(map, SKYLINE_LEFT - 92);
  for (let x = -7; x < SKYLINE_WIDTH;) {
    const width = 8 + Math.floor(random() * 15);
    const height = Math.round((7 + random() * 17) * ceiling(x + width / 2));
    building(map, x, width, height, 'farFront', Math.floor(random() * 5));
    litWindows(map, random, x, width, height, 0.45);
    x += width + (random() < 0.3 ? 3 : 0);
  }
  drawFarCastle(map, SKYLINE_LEFT + 56);
  map.rect('farFront', 0, SKYLINE_HEIGHT - 3, SKYLINE_WIDTH, 3);
});

/** Faixa do mar ou do piso que anda na própria velocidade, como na troca de linha do console. */
export interface GroundRow {
  /** Distância até a linha dos pés: negativa ao fundo, positiva em direção a quem vê. */
  readonly depth: number;
  readonly map: Pixmap;
}

/** O desenho do mar se repete a cada tantos pixels. */
export const SEA_PERIOD = 128;

export function seaRows(horizon: number, shore: number): readonly GroundRow[] {
  const random = seeded(27);
  const rows: GroundRow[] = [];
  for (let depth = horizon, index = 0; depth < shore; index += 1) {
    const height = Math.min(2 + Math.floor(index / 2), shore - depth);
    const near = (depth - horizon) / (shore - horizon);
    const ink: InkName = near > 0.45 ? 'seaDeep' : 'sea';
    rows.push({
      depth,
      map: drawn(HALF_VIEW * 2 + SEA_PERIOD, height, (map) => {
        map.rect(ink, 0, 0, map.width, height);
        for (let wave = 0; wave < 7; wave += 1) {
          const x = Math.floor(random() * SEA_PERIOD);
          const length = 4 + Math.floor(random() * (6 + near * 16));
          const y = Math.floor(random() * height);
          const tone: InkName = random() < 0.2 ? 'seaFoam' : near > 0.45 ? 'sea' : 'seaLight';
          for (let copy = x; copy < map.width; copy += SEA_PERIOD) {
            map.rect(tone, copy, y, length);
          }
          // A onda que passa da borda continua do outro lado da repetição.
          map.rect(tone, x - SEA_PERIOD, y, length);
        }
      }),
    });
    depth += height;
  }
  return rows;
}
