import { type InkName } from './inks';
import { drawTextCentered, textWidth } from './letters';
import { drawn, type Pixmap } from './pixmap';
import { drawFlowers } from './props';

type RoofTone = 'Red' | 'Blue' | 'Green' | 'Gold';

interface House {
  readonly x: number;
  readonly width: number;
  /** Altura da parede, sem o telhado. */
  readonly wall: number;
  readonly roof: number;
  readonly tone: RoofTone;
  readonly paint: readonly [light: InkName, shade: InkName];
  readonly door: number;
  readonly windows: readonly (readonly [x: number, y: number])[];
  readonly chimney?: number;
  readonly awning?: readonly [x: number, width: number, tone: InkName];
  readonly sign?: string;
}

/** Coluna do desenho que corresponde ao centro da praça. */
export const TOWN_CENTER = 216;
const TOWN_WIDTH = TOWN_CENTER + 134;
const TOWN_HEIGHT = 104;
/** Centro do relógio da torre, a partir do canto de cima do desenho. */
export const CLOCK = { x: TOWN_CENTER, y: 38 } as const;

const HOUSES: readonly House[] = [
  {
    x: -214,
    width: 48,
    wall: 54,
    roof: 19,
    tone: 'Green',
    paint: ['mint', 'mintShade'],
    door: 27,
    windows: [
      [6, 8],
      [29, 8],
      [6, 32],
    ],
  },
  {
    x: -158,
    width: 60,
    wall: 42,
    roof: 23,
    tone: 'Gold',
    paint: ['sky', 'skyShade'],
    door: 38,
    windows: [[8, 18]],
    awning: [2, 56, 'roofRed'],
    sign: 'CAFÉ',
  },
  {
    x: -77,
    width: 54,
    wall: 38,
    roof: 25,
    tone: 'Red',
    paint: ['wall', 'wallShade'],
    door: 19,
    windows: [
      [4, 11],
      [37, 11],
    ],
    chimney: 7,
  },
  {
    x: 23,
    width: 54,
    wall: 40,
    roof: 23,
    tone: 'Blue',
    paint: ['rose', 'roseShade'],
    door: 32,
    windows: [[8, 16]],
    awning: [2, 50, 'flowerPink'],
    sign: 'LOJA',
  },
  {
    x: 87,
    width: 42,
    wall: 50,
    roof: 20,
    tone: 'Green',
    paint: ['wall', 'wallShade'],
    door: 4,
    windows: [
      [5, 6],
      [24, 6],
      [24, 28],
    ],
  },
];

/** Telhado de telhas em fiadas, visto de frente, com beiral sobre a parede. */
function drawRoof(map: Pixmap, house: House, base: number): void {
  const { x, width, wall, roof, tone } = house;
  const light = `roof${tone}Light` as const;
  const middle = `roof${tone}` as const;
  const dark = `roof${tone}Dark` as const;
  const top = base - wall - roof;
  for (let row = 0; row < roof; row += 1) {
    const inset = Math.max(0, Math.round(((roof - row) / roof) * 7) - 1);
    const start = x - 4 + inset;
    const span = width + 8 - inset * 2;
    const step = row % 5;
    map.rect('outlineSoft', start, top + row, span);
    map.rect(step === 0 ? light : step === 4 ? dark : middle, start + 1, top + row, span - 2);
    if (step > 0) {
      const shift = Math.floor(row / 5) % 2 === 0 ? 0 : 4;
      for (let notch = x - 8 + shift; notch < start + span - 2; notch += 8) {
        if (notch > start + 1) {
          map.dot(dark, notch, top + row);
          if (step === 1 && notch + 2 < start + span - 1) {
            map.dot(light, notch + 2, top + row);
          }
        }
      }
    }
  }
  // Cumeeira e beiral.
  map.box('outlineSoft', light, x + 1, top - 3, width - 2, 4);
  map.rect(middle, x + 2, top - 1, width - 4);
  map.box('outlineSoft', middle, x - 5, base - wall - 2, width + 10, 4);
  map.rect(light, x - 4, base - wall - 1, width + 8);
}

function drawWindow(map: Pixmap, x: number, y: number): void {
  map.box('outlineSoft', 'white', x, y, 13, 14);
  map.rect('glass', x + 2, y + 2, 9, 10);
  map.rect('glassShade', x + 2, y + 2, 9, 2);
  for (const [dx, dy] of [
    [4, 5],
    [3, 6],
    [9, 9],
    [8, 10],
  ] as const) {
    map.dot('glassShine', x + dx, y + dy);
  }
  map.column('white', x + 6, y + 2, 10);
  map.rect('white', x + 2, y + 6, 9);
  // Jardineira.
  map.box('outlineSoft', 'woodLight', x - 1, y + 14, 15, 4);
  map.rect('leaf', x, y + 13, 13, 2);
  for (let flower = 0; flower < 4; flower += 1) {
    map.rect(flower % 2 === 0 ? 'flowerRed' : 'flowerPink', x + 1 + flower * 3, y + 12, 2, 2);
  }
}

function drawDoor(map: Pixmap, x: number, base: number): void {
  map.rect('outlineSoft', x + 1, base - 26, 14, 26);
  map.rect('outlineSoft', x, base - 24, 16, 24);
  map.rect('wood', x + 2, base - 24, 12, 24);
  map.rect('woodLight', x + 2, base - 24, 12);
  map.column('woodDark', x + 6, base - 23, 23);
  map.column('woodDark', x + 10, base - 23, 23);
  map.box('outlineSoft', 'glass', x + 4, base - 21, 8, 7);
  map.column('outlineSoft', x + 8, base - 21, 7);
  map.rect('gold', x + 11, base - 11, 2, 2);
  map.box('outlineSoft', 'stone', x - 2, base - 3, 20, 4);
}

function drawAwning(map: Pixmap, x: number, y: number, width: number, tone: InkName): void {
  map.rect('outlineSoft', x - 1, y - 1, width + 2, 9);
  for (let column = 0; column < width; column += 1) {
    const stripe = Math.floor(column / 5) % 2 === 0 ? tone : 'white';
    const isEdge = column % 5 === 0 || column % 5 === 4;
    map.column(stripe, x + column, y, isEdge ? 8 : 9);
    map.dot('outlineSoft', x + column, y + (isEdge ? 8 : 9));
  }
  map.rect('whiteShade', x, y, width);
}

/** Letreiro pendurado na frente do telhado. */
function drawShopSign(map: Pixmap, center: number, y: number, text: string): void {
  const width = textWidth(text) + 10;
  const left = Math.round(center - width / 2);
  map.box('outlineSoft', 'gold', left, y, width, 13);
  map.box('goldDark', 'wall', left + 2, y + 2, width - 4, 9);
  drawTextCentered(map, text, center, y + 4, 'roofRedDark');
}

function drawHouse(map: Pixmap, house: House, base: number): void {
  const { x, width, wall, paint } = house;
  const [light, shade] = paint;
  const top = base - wall;
  if (house.chimney !== undefined) {
    const left = x + house.chimney;
    const chimneyTop = top - house.roof - 11;
    map.box('outlineSoft', 'brickRed', left, chimneyTop, 9, 16);
    map.box('outlineSoft', 'stone', left - 1, chimneyTop, 11, 4);
    map.rect('brickDark', left + 1, chimneyTop + 7, 7);
  }
  map.box('outlineSoft', light, x, top, width, wall);
  map.rect(shade, x + width - 5, top, 4, wall - 1);
  map.dither(shade, x + width - 9, top, 4, wall - 1, 0.5);
  // Sombra do beiral e rodapé de pedra.
  map.rect(shade, x + 1, top + 1, width - 2, 3);
  map.dither(shade, x + 1, top + 4, width - 2, 2, 0.5);
  map.rect('stoneShade', x + 1, base - 6, width - 2, 5);
  map.rect('stone', x + 1, base - 6, width - 2, 2);
  for (let joint = x + 7; joint < x + width - 2; joint += 9) {
    map.column('stoneDark', joint, base - 5, 4);
  }
  for (const [windowX, windowY] of house.windows) {
    drawWindow(map, x + windowX, top + windowY);
  }
  drawDoor(map, x + house.door, base);
  if (house.awning) {
    const [awningX, awningWidth, tone] = house.awning;
    drawAwning(map, x + awningX, top + 4, awningWidth, tone);
  }
  drawRoof(map, house, base);
  if (house.sign !== undefined) {
    drawShopSign(map, x + width / 2, top - 17, house.sign);
  }
}

/** Torre do relógio, no centro da praça. Os ponteiros são desenhados na hora, por cima. */
function drawTower(map: Pixmap, center: number, base: number): void {
  const left = center - 14;
  map.box('outlineSoft', 'wall', left, base - 58, 28, 58);
  map.rect('wallShade', left + 22, base - 57, 5, 57);
  map.dither('wallShade', left + 18, base - 57, 4, 57, 0.5);
  for (let y = base - 54; y < base - 8; y += 10) {
    map.rect('stone', left + 1, y, 5, 5);
    map.rect('stoneShade', left + 1, y + 4, 5);
    map.rect('stoneShade', left + 22, y + 5, 5, 5);
  }
  map.box('outlineSoft', 'glass', center - 4, base - 46, 8, 13);
  map.rect('outlineSoft', center - 3, base - 47, 6);
  map.rect('glassShade', center - 3, base - 45, 6, 3);
  map.column('outlineSoft', center, base - 45, 11);
  // Portal.
  map.disc('outlineSoft', center - 8, base - 28, 16, 16);
  map.rect('outlineSoft', center - 8, base - 20, 16, 20);
  map.disc('woodDark', center - 6, base - 26, 12, 12);
  map.rect('woodDark', center - 6, base - 20, 12, 20);
  map.column('wood', center - 1, base - 26, 26);
  map.box('outlineSoft', 'stone', left - 3, base - 6, 34, 7);
  map.rect('stoneLight', left - 2, base - 5, 32);

  // Cabeça da torre, com o relógio.
  const head = base - 82;
  map.box('outlineSoft', 'wall', center - 16, head, 32, 27);
  map.rect('wallShade', center + 11, head + 1, 4, 25);
  map.box('outlineSoft', 'stone', center - 18, head + 24, 36, 4);
  map.rect('stoneLight', center - 17, head + 25, 34);
  map.disc('outlineSoft', center - 11, head + 2, 22);
  map.disc('gold', center - 10, head + 3, 20);
  map.disc('goldDark', center - 9, head + 4, 18);
  map.disc('glassShine', center - 8, head + 5, 16);
  for (const [dx, dy] of [
    [-1, 0],
    [0, 0],
    [-1, 14],
    [0, 14],
    [-8, 7],
    [-8, 8],
    [7, 7],
    [7, 8],
  ] as const) {
    map.dot('outlineSoft', center + dx, head + 5 + dy);
  }
  // Telhado em pirâmide e bandeirinha.
  for (let row = 0; row < 16; row += 1) {
    const half = 3 + row;
    const y = head - 16 + row;
    map.rect('outlineSoft', center - half, y, half * 2);
    map.rect(row % 4 === 3 ? 'roofRedDark' : 'roofRed', center - half + 1, y, half * 2 - 2);
    map.rect('roofRedLight', center - half + 1, y, Math.ceil(half / 2));
  }
  map.box('outlineSoft', 'roofRedLight', center - 20, head - 1, 40, 4);
  map.rect('roofRed', center - 19, head + 1, 38);
  map.box('outlineSoft', 'gold', center - 2, head - 19, 4, 4);
}

/** Cerca branca que fecha o beco entre duas casas. */
function drawPickets(map: Pixmap, x: number, width: number, base: number): void {
  map.rect('outlineSoft', x, base - 10, width, 4);
  map.rect('white', x, base - 9, width, 2);
  for (let post = x; post < x + width - 3; post += 6) {
    map.rect('outlineSoft', post, base - 14, 5, 14);
    map.rect('white', post + 1, base - 13, 3, 12);
    map.column('whiteShade', post + 3, base - 13, 12);
    map.clear(post, base - 14, 1, 1);
    map.clear(post + 4, base - 14, 1, 1);
  }
}

/** Fileira de casas da praça, com a torre do relógio no meio. */
export const TOWN = drawn(TOWN_WIDTH, TOWN_HEIGHT, (map) => {
  const base = TOWN_HEIGHT - 1;
  drawPickets(map, TOWN_CENTER - 97, 20, base);
  drawPickets(map, TOWN_CENTER + 77, 10, base);
  for (const house of HOUSES) {
    drawHouse(map, { ...house, x: house.x + TOWN_CENTER }, base);
  }
  drawTower(map, TOWN_CENTER, base);
  for (const [x, width] of [
    [-208, 18],
    [-150, 26],
    [-76, 16],
    [-40, 15],
    [29, 22],
    [108, 18],
  ] as const) {
    drawFlowers(map, TOWN_CENTER + x, base - 6, width, x + 220);
  }
});

const RAILING_TILE = 56;
const RAILING_HEIGHT = 34;

/** Mureta de pedra do mirante. Entre os balaústres se vê o mar. */
export const RAILING = drawn(RAILING_TILE * 5 + 12, RAILING_HEIGHT, (map) => {
  const base = RAILING_HEIGHT;
  const top = base - 23;
  for (let x = 0; x < map.width; x += 8) {
    map.rect('outlineSoft', x + 1, top + 4, 6, 14);
    map.rect('stone', x + 2, top + 5, 4, 12);
    map.column('stoneLight', x + 2, top + 5, 12);
    map.rect('outlineSoft', x + 1, top + 5, 1, 2);
    map.clear(x + 1, top + 8, 1, 2);
    map.clear(x + 6, top + 8, 1, 2);
    map.column('stoneShade', x + 5, top + 5, 12);
  }
  map.box('outlineSoft', 'stone', 0, top, map.width, 5);
  map.rect('stoneLight', 1, top + 1, map.width - 2);
  map.rect('stoneShade', 1, top + 3, map.width - 2);
  map.box('outlineSoft', 'stone', 0, base - 6, map.width, 6);
  map.rect('stoneLight', 1, base - 5, map.width - 2);
  map.rect('stoneShade', 1, base - 2, map.width - 2);
  for (let post = 0, index = 0; post < map.width; post += RAILING_TILE, index += 1) {
    map.box('outlineSoft', 'stone', post, top - 1, 12, base - top + 1);
    map.column('stoneLight', post + 1, top, base - top - 1);
    map.rect('stoneShade', post + 8, top, 3, base - top - 1);
    map.box('outlineSoft', 'stoneLight', post - 1, top - 3, 14, 4);
    if (index % 2 === 1) {
      drawFlowers(map, post + 1, top - 8, 10, index);
    } else {
      map.disc('outlineSoft', post + 2, top - 10, 8);
      map.disc('stone', post + 3, top - 9, 6);
      map.rect('stoneLight', post + 4, top - 8, 2, 2);
    }
  }
});
