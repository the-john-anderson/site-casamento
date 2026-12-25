import { type InkName } from './inks';
import { drawn, type InkKey, type Pixmap } from './pixmap';

export const ALTAR_CENTER = 128;
const ALTAR_WIDTH = ALTAR_CENTER * 2;
const ALTAR_HEIGHT = 112;

/** Pontos das arandelas e janelas do altar, relativos ao canto superior esquerdo, para halos quentes. */
export const ALTAR_LANTERNS = [
  { x: ALTAR_CENTER - 48, y: ALTAR_HEIGHT - 44 },
  { x: ALTAR_CENTER + 48, y: ALTAR_HEIGHT - 44 },
  { x: ALTAR_CENTER, y: ALTAR_HEIGHT - 81 },
  { x: ALTAR_CENTER - 112, y: ALTAR_HEIGHT - 51 },
  { x: ALTAR_CENTER + 112, y: ALTAR_HEIGHT - 51 },
] as const;

const BUNTING_COLORS: readonly InkName[] = [
  'buntingRed',
  'buntingGold',
  'buntingCyan',
  'buntingPink',
  'buntingGreen',
];

const ROSE_HEART: readonly string[] = [
  '..rr.rr..',
  '.rplrprr.',
  'rplrrrrrr',
  'rrrrrrrrr',
  '.rrrrrrr.',
  '..rrrrr..',
  '...rrr...',
  '....r....',
];

const ROSE_KEY: InkKey = {
  r: 'heartGlow',
  p: 'buntingPink',
  l: 'heartGlowLight',
};

const ALTAR_FLOWERS: readonly InkName[] = ['altarRose', 'altarPink', 'altarBlossom', 'buntingGold'];

/** Bandeirolas triangulares presas a uma corda curva entre dois pontos. */
function drawBunting(
  map: Pixmap,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  sag: number,
  step = 7,
  shift = 0,
): void {
  const span = Math.max(1, x1 - x0);
  const ropeY = (x: number): number => {
    const t = (x - x0) / span;
    const base = y0 + (y1 - y0) * t;
    return Math.round(base + 4 * sag * t * (1 - t));
  };
  for (let x = x0; x <= x1; x += 1) {
    map.dot('outlineSoft', x, ropeY(x));
  }
  for (let x = x0 + 2, index = shift; x <= x1 - 5; x += step, index += 1) {
    const y = ropeY(x + 2) + 1;
    const tone = BUNTING_COLORS[index % BUNTING_COLORS.length] ?? 'buntingGold';
    map.rect('outlineSoft', x, y, 5, 1);
    map.rect(tone, x + 1, y, 3, 2);
    map.dot('outlineSoft', x, y + 1);
    map.dot('outlineSoft', x + 4, y + 1);
    map.dot('outlineSoft', x + 1, y + 2);
    map.dot(tone, x + 2, y + 2);
    map.dot('outlineSoft', x + 3, y + 2);
    map.dot('outlineSoft', x + 2, y + 3);
    map.dot('white', x + 1, y);
  }
}

/** Canteiro iluminado pelas lanternas do altar. */
function drawAltarFlowerBox(map: Pixmap, x: number, y: number, width: number, shift: number): void {
  for (let col = 0; col < width; col += 1) {
    const wave = [2, 1, 0, 0, 1, 2, 1, 0][(col + shift) % 8] ?? 0;
    map.column('altarLeafDark', x + col, y + wave, 6 - wave);
    map.column('altarLeaf', x + col, y + wave, 3);
    if ((col + shift) % 3 === 0) {
      map.dot('altarLeafLight', x + col, y + wave + 1);
    }
  }
  for (let f = 0; f * 4 + 3 < width; f += 1) {
    const tone = ALTAR_FLOWERS[(f + shift) % ALTAR_FLOWERS.length] ?? 'altarPink';
    const fx = x + f * 4 + 1;
    const fy = y + ((f + shift) % 2);
    map.rect(tone, fx, fy, 3, 3);
    map.dot('white', fx, fy);
    map.dot(tone === 'buntingGold' ? 'goldDark' : 'buntingGold', fx + 1, fy + 1);
  }
}

/** Buquê pixelado para guirlanda do arco, sempre vivo sob as lanternas. */
function drawGarlandBloom(map: Pixmap, cx: number, cy: number, shift: number): void {
  map.disc('outlineSoft', cx - 5, cy - 4, 10, 8);
  map.disc('altarLeafDark', cx - 4, cy - 3, 8, 6);
  map.disc('altarLeaf', cx - 4, cy - 3, 7, 4);
  map.dot('altarLeafLight', cx - 2, cy - 2);
  map.dot('altarLeafLight', cx + 2, cy - 1);
  const first = ALTAR_FLOWERS[shift % ALTAR_FLOWERS.length] ?? 'altarRose';
  const second = ALTAR_FLOWERS[(shift + 2) % ALTAR_FLOWERS.length] ?? 'altarPink';
  map.rect(first, cx - 3, cy - 2, 3, 3);
  map.dot('white', cx - 3, cy - 2);
  map.dot('buntingGold', cx - 2, cy - 1);
  map.rect(second, cx + 1, cy - 1, 3, 3);
  map.dot('white', cx + 1, cy - 1);
  map.dot('goldLight', cx + 2, cy);
}

/** Janela ogival acesa na torre do templo-castelo. */
function drawCastleWindow(map: Pixmap, cx: number, y: number): void {
  map.disc('outlineSoft', cx - 4, y, 8, 8);
  map.rect('outlineSoft', cx - 4, y + 4, 8, 10);
  map.disc('glass', cx - 3, y + 1, 6, 6);
  map.rect('glass', cx - 3, y + 4, 6, 9);
  map.rect('glassShine', cx - 2, y + 3, 2, 7);
  map.rect('glassShade', cx + 1, y + 5, 2, 7);
  map.column('outlineSoft', cx, y + 2, 11);
  map.rect('outlineSoft', cx - 3, y + 7, 6);
  map.box('outlineSoft', 'altarLight', cx - 5, y + 13, 10, 3);
}

/** Torre externa do templo-castelo, visível nas laterais do desktop. */
function drawOuterTower(map: Pixmap, cx: number, base: number, flagDir: -1 | 1): void {
  const width = 24;
  const left = cx - width / 2;
  const wallHeight = 64;
  const top = base - wallHeight;

  map.box('outlineSoft', 'altarStone', left, top, width, wallHeight);
  map.rect('altarLight', left + 1, top + 1, 4, wallHeight - 2);
  map.rect('altarShade', left + width - 6, top + 1, 5, wallHeight - 2);
  map.dither('altarShade', left + width - 10, top + 1, 4, wallHeight - 2, 0.5);

  for (let y = top + 6; y < base - 8; y += 9) {
    map.rect('altarLight', left + 1, y, 5, 4);
    map.rect('altarDark', left + 1, y + 4, 5);
    map.rect('altarDark', left + width - 6, y + 5, 5, 4);
  }

  map.box('outlineSoft', 'altarStone', left - 2, base - 7, width + 4, 8);
  map.rect('altarLight', left - 1, base - 6, width + 2);
  map.box('outlineSoft', 'altarLight', left - 2, top - 2, width + 4, 5);
  map.rect('altarShade', left - 1, top + 1, width + 2);

  // Ameias.
  for (let x = left - 2; x <= left + width - 2; x += 6) {
    map.box('outlineSoft', 'altarLight', x, top - 6, 5, 5);
    map.rect('altarStone', x + 1, top - 4, 3, 2);
  }

  // Telhado pontudo azul-real com remate dourado.
  const roofBase = top - 6;
  const roofHeight = 20;
  for (let row = 0; row < roofHeight; row += 1) {
    const half = Math.max(1, Math.round(((row + 1) / roofHeight) * 12));
    const y = roofBase - roofHeight + row;
    map.rect('outlineSoft', cx - half - 1, y, half * 2 + 2);
    const tone: InkName = row % 4 === 3 ? 'roofBlueDark' : 'roofBlue';
    map.rect(tone, cx - half, y, half * 2);
    map.rect('roofBlueLight', cx - half, y, Math.max(1, Math.ceil(half * 0.45)));
  }
  const tipY = roofBase - roofHeight;
  map.column('outlineSoft', cx, tipY - 8, 9);
  map.rect('goldLight', cx - 1, tipY - 10, 3, 2);
  map.dot('outlineSoft', cx, tipY - 11);
  for (let i = 0; i < 8; i += 1) {
    const h = i < 4 ? 4 : i < 6 ? 3 : 2;
    const fx = cx + flagDir * (i + 1);
    map.column('outlineSoft', fx, tipY - 8, h + 2);
    map.column(i % 3 === 0 ? 'buntingGold' : 'buntingRed', fx, tipY - 7, h);
  }

  drawCastleWindow(map, cx, top + 9);
  // Nicho iluminado na base.
  map.disc('outlineSoft', cx - 5, base - 25, 10, 10);
  map.rect('outlineSoft', cx - 5, base - 20, 10, 13);
  map.disc('altarDark', cx - 4, base - 24, 8, 8);
  map.rect('altarDark', cx - 4, base - 20, 8, 13);
  map.rect('lamp', cx - 1, base - 21, 2, 4);
}

/** Galeria lateral simétrica com arcadas vazadas e jardineiras floridas. */
function drawWing(map: Pixmap, left: number, width: number, base: number): void {
  const top = base - 26;
  map.box('outlineSoft', 'altarStone', left, base - 10, width, 11);
  map.rect('altarLight', left + 1, base - 9, width - 2);
  map.rect('altarShade', left + 1, base - 3, width - 2, 2);
  map.box('outlineSoft', 'altarLight', left, top, width, 5);
  map.rect('altarShade', left + 1, top + 3, width - 2);
  const mid = left + Math.floor(width / 2) - 2;
  for (const px of [left, mid, left + width - 5]) {
    map.box('outlineSoft', 'altarStone', px, top + 4, 5, 17);
    map.column('altarLight', px + 1, top + 5, 15);
  }
  drawAltarFlowerBox(map, left + 5, top - 6, Math.floor(width / 2) - 7, left);
  drawAltarFlowerBox(map, mid + 5, top - 6, Math.floor(width / 2) - 9, left + 3);
}

/** Torrezinha gêmea que emoldura o arco central (cabe inteira no celular de 360px). */
function drawInnerTurret(map: Pixmap, cx: number, base: number, flagDir: -1 | 1): void {
  const width = 16;
  const left = cx - width / 2;
  const wallHeight = 72;
  const top = base - wallHeight;

  map.box('outlineSoft', 'altarStone', left, top, width, wallHeight);
  map.rect('altarLight', left + 1, top + 1, 4, wallHeight - 2);
  map.rect('altarShade', left + width - 5, top + 1, 4, wallHeight - 2);
  map.column('altarShade', left + 6, top + 10, wallHeight - 18);
  map.column('altarLight', left + 7, top + 10, wallHeight - 18);
  map.column('altarShade', left + 10, top + 10, wallHeight - 18);

  map.box('outlineSoft', 'altarStone', left - 2, base - 7, width + 4, 8);
  map.rect('altarLight', left - 1, base - 6, width + 2);
  map.box('outlineSoft', 'gold', left - 1, top + 6, width + 2, 4);
  map.rect('goldLight', left, top + 7, width);
  map.box('outlineSoft', 'altarLight', left - 2, top - 2, width + 4, 5);
  map.rect('altarShade', left - 1, top + 1, width + 2);

  const roofBase = top - 2;
  const roofHeight = 16;
  for (let row = 0; row < roofHeight; row += 1) {
    const half = Math.max(1, Math.round(((row + 1) / roofHeight) * 9));
    const y = roofBase - roofHeight + row;
    map.rect('outlineSoft', cx - half - 1, y, half * 2 + 2);
    const tone: InkName = row % 4 === 3 ? 'roofRedDark' : 'roofRed';
    map.rect(tone, cx - half, y, half * 2);
    map.rect('roofRedLight', cx - half, y, Math.max(1, Math.ceil(half * 0.45)));
  }
  const tipY = roofBase - roofHeight;
  map.column('outlineSoft', cx, tipY - 7, 8);
  map.rect('goldLight', cx - 1, tipY - 3, 3, 2);
  for (let i = 0; i < 6; i += 1) {
    const h = i < 3 ? 3 : 2;
    const fx = cx + flagDir * (i + 1);
    map.column('outlineSoft', fx, tipY - 7, h + 2);
    map.column(i % 2 === 0 ? 'buntingGold' : 'buntingPink', fx, tipY - 6, h);
  }

  // Arandela acesa voltada para o portal do altar.
  const lampX = cx + (flagDir === -1 ? 8 : -8);
  const lampY = base - 48;
  map.rect('outlineSoft', lampX - 3, lampY + 1, 7, 2);
  map.box('outlineSoft', 'lampShade', lampX - 3, lampY + 2, 7, 8);
  map.rect('lamp', lampX - 2, lampY + 3, 5, 6);
  map.rect('gold', lampX - 2, lampY, 5, 2);
  map.rect('iron', lampX - 2, lampY + 10, 5, 2);
}

/** Arco central do templo-altar com frontão real, rosácea de coração e guirlanda de flores. */
function drawCentralArch(map: Pixmap, center: number, base: number): void {
  const outerHalf = 48;
  const innerHalf = 36;
  const springY = base - 30;
  const archApexY = springY - innerHalf; // base - 66
  const pedimentTop = base - 82;

  // Corpo principal da fachada acima do vão do arco.
  map.box('outlineSoft', 'altarStone', center - outerHalf, pedimentTop, outerHalf * 2, 54);
  map.rect('altarLight', center - outerHalf + 1, pedimentTop + 1, outerHalf * 2 - 2, 3);
  map.rect('altarShade', center + outerHalf - 8, pedimentTop + 1, 7, 52);
  // Frisos horizontais de alvenaria.
  for (const fy of [pedimentTop + 9, pedimentTop + 18]) {
    map.rect('altarShade', center - outerHalf + 2, fy, outerHalf * 2 - 4);
    map.rect('altarLight', center - outerHalf + 2, fy + 1, outerHalf * 2 - 4);
  }

  // Coroamento central escalonado em torno do vitral de coração.
  map.box('outlineSoft', 'altarStone', center - 20, pedimentTop - 10, 40, 12);
  map.rect('altarLight', center - 19, pedimentTop - 9, 38, 2);
  map.box('outlineSoft', 'altarLight', center - 12, pedimentTop - 14, 24, 5);
  map.box('outlineSoft', 'gold', center - 3, pedimentTop - 18, 6, 5);
  map.rect('goldLight', center - 2, pedimentTop - 17, 4, 2);

  // Recorta a abertura em arco semicircular limpo.
  for (let y = archApexY; y <= base; y += 1) {
    let span = innerHalf;
    if (y < springY) {
      const ratio = (springY - y) / innerHalf;
      if (ratio >= 1) {
        continue;
      }
      span = Math.round(innerHalf * Math.sqrt(1 - ratio * ratio));
    }
    map.clear(center - span, y, span * 2, 1);
    map.dot('outlineSoft', center - span, y);
    map.dot('outlineSoft', center + span - 1, y);
    if (y < springY + 2) {
      map.rect('gold', center - span - 2, y, 2, 1);
      map.rect('gold', center + span, y, 2, 1);
      map.dot('goldLight', center - span - 2, y);
      map.dot('outlineSoft', center - span - 3, y);
      map.dot('outlineSoft', center + span + 2, y);
    }
  }

  // Pilastras internas que sustentam o arco até o chão.
  for (const side of [-1, 1] as const) {
    const px = side === -1 ? center - outerHalf : center + innerHalf;
    const pw = outerHalf - innerHalf;
    map.box('outlineSoft', 'altarStone', px, springY, pw, base - springY + 1);
    map.rect('altarLight', px + 1, springY + 1, 3, base - springY - 1);
    map.rect('altarShade', px + pw - 3, springY + 1, 2, base - springY - 1);
    map.box('outlineSoft', 'gold', px - 1, springY - 2, pw + 2, 4);
    map.rect('goldLight', px, springY - 1, pw);
  }

  // Degrau de mármore ligando o portal ao tapete vermelho.
  map.box('outlineSoft', 'altarLight', center - innerHalf - 4, base - 4, (innerHalf + 4) * 2, 5);
  map.rect('altarStone', center - innerHalf - 3, base - 2, (innerHalf + 4) * 2 - 2, 2);

  // Cornija dourada com pequenas ameias laterais.
  map.box(
    'outlineSoft',
    'altarLight',
    center - outerHalf - 2,
    pedimentTop - 2,
    outerHalf * 2 + 4,
    4,
  );
  map.rect('gold', center - outerHalf, pedimentTop, outerHalf * 2);
  for (const cx of [center - 42, center - 30, center + 26, center + 38]) {
    map.box('outlineSoft', 'altarLight', cx, pedimentTop - 5, 6, 4);
  }

  // Rosácea central em vitral de coração, livre acima do vão do arco.
  const medalCenterY = pedimentTop + 2;
  map.disc('outlineSoft', center - 11, medalCenterY - 11, 22, 22);
  map.disc('gold', center - 10, medalCenterY - 10, 20, 20);
  map.disc('goldLight', center - 9, medalCenterY - 9, 18, 18);
  map.disc('outlineSoft', center - 8, medalCenterY - 8, 16, 16);
  map.disc('altarDark', center - 7, medalCenterY - 7, 14, 14);
  map.rows(ROSE_HEART, ROSE_KEY, center - 4, medalCenterY - 4);

  // Guirlanda contínua de flores exatamente sobre a pedra do arco e pilastras.
  for (const [dx, dy, shift] of [
    [-40, -10, 0],
    [40, -10, 2],
    [-40, -22, 1],
    [40, -22, 3],
    [-39, -34, 2],
    [39, -34, 0],
    [-34, -47, 3],
    [34, -47, 1],
    [-25, -58, 0],
    [25, -58, 2],
    [-14, -65, 1],
    [14, -65, 3],
  ] as const) {
    drawGarlandBloom(map, center + dx, base + dy, shift);
  }
  // Flor de fecho ligando a guirlanda bem no topo do arco.
  map.rect('altarLeaf', center - 4, base - 68, 8, 3);
  map.rect('altarRose', center - 2, base - 68, 4, 3);
  map.dot('buntingGold', center - 1, base - 67);
  map.dot('white', center - 2, base - 68);
}

/** Templo-castelo do altar na Fase 3: arco florido, vitral de coração, torres e bandeirinhas. */
export const ALTAR = drawn(ALTAR_WIDTH, ALTAR_HEIGHT, (map) => {
  const base = ALTAR_HEIGHT - 1;
  drawWing(map, 26, 40, base);
  drawWing(map, ALTAR_WIDTH - 66, 40, base);
  drawOuterTower(map, 16, base, -1);
  drawOuterTower(map, ALTAR_WIDTH - 16, base, 1);
  drawCentralArch(map, ALTAR_CENTER, base);
  drawInnerTurret(map, ALTAR_CENTER - 56, base, -1);
  drawInnerTurret(map, ALTAR_CENTER + 56, base, 1);

  // Bandeirinhas coloridas atravessando as alas e emoldurando a rosácea sem tampá-la.
  drawBunting(map, 28, base - 62, ALTAR_CENTER - 64, base - 64, 9, 6, 0);
  drawBunting(map, ALTAR_CENTER + 64, base - 64, ALTAR_WIDTH - 28, base - 62, 9, 6, 2);
  drawBunting(map, ALTAR_CENTER - 48, base - 74, ALTAR_CENTER - 13, base - 78, 5, 6, 1);
  drawBunting(map, ALTAR_CENTER + 13, base - 78, ALTAR_CENTER + 48, base - 74, 5, 6, 3);
});
