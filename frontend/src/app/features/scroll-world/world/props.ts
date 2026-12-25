import { type InkName } from './inks';
import { drawTextCentered } from './letters';
import { drawn, type InkKey, type Pixmap } from './pixmap';

/** Objetos soltos da praça. Todos têm o pé na última linha e ficam centrados na largura. */

const FLOWERS: readonly InkName[] = ['flowerRed', 'flowerPink', 'flowerWhite', 'flowerYellow'];

/** Moita baixa com flores, usada em vasos e canteiros. */
export function drawFlowers(map: Pixmap, x: number, y: number, width: number, shift = 0): void {
  for (let column = 0; column < width; column += 1) {
    const wave = [2, 1, 0, 0, 1, 2, 1, 0][(column + shift) % 8] ?? 0;
    map.column('leafDark', x + column, y + wave, 6 - wave);
    map.column('leaf', x + column, y + wave, 3);
    if ((column + shift) % 3 === 0) {
      map.dot('leafLight', x + column, y + wave + 1);
    }
  }
  for (let flower = 0; flower * 5 + 3 < width; flower += 1) {
    const color = FLOWERS[(flower + shift) % FLOWERS.length] ?? 'flowerPink';
    const left = x + flower * 5 + 1;
    const top = y + ((flower + shift) % 2);
    map.rect(color, left, top, 3, 3);
    map.dot(color === 'flowerYellow' ? 'goldDark' : 'flowerYellow', left + 1, top + 1);
    map.dot('white', left, top);
  }
}

export const LAMP = drawn(17, 56, (map) => {
  map.rect('outline', 7, 0, 3, 3);
  map.dot('gold', 8, 1);
  map.rect('outline', 4, 3, 9, 1);
  map.rect('outline', 2, 4, 13, 3);
  map.rect('iron', 4, 4, 9);
  map.rect('ironLight', 3, 5, 11);
  map.rect('outline', 3, 7, 11, 10);
  map.rect('lampShade', 4, 7, 9, 9);
  map.rect('lamp', 5, 8, 5, 7);
  map.column('iron', 8, 7, 9);
  map.rect('outline', 4, 16, 9, 2);
  map.rect('ironLight', 5, 16, 7);
  map.rect('outline', 6, 18, 5, 33);
  map.column('ironLight', 7, 18, 32);
  map.column('iron', 8, 18, 32);
  map.column('iron', 9, 18, 32);
  map.box('outline', 'ironLight', 5, 28, 7, 4);
  map.box('outline', 'iron', 4, 47, 9, 5);
  map.rect('ironLight', 5, 48, 7);
  map.box('outline', 'iron', 2, 51, 13, 5);
  map.rect('ironLight', 3, 52, 11);
});

export const BENCH = drawn(36, 19, (map) => {
  for (const y of [0, 5]) {
    map.box('outline', 'woodLight', 0, y, 36, 5);
    map.rect('wood', 1, y + 3, 34);
  }
  map.box('outline', 'woodLight', 0, 10, 36, 4);
  map.rect('brickPale', 1, 11, 34);
  for (const x of [3, 29]) {
    map.box('outline', 'iron', x, 13, 4, 6);
  }
});

export const PLANTER = drawn(26, 20, (map) => {
  drawFlowers(map, 2, 0, 22);
  map.box('outline', 'stone', 1, 6, 24, 5);
  map.rect('stoneLight', 2, 7, 22);
  map.box('outline', 'stoneShade', 3, 10, 20, 10);
  map.rect('stone', 4, 11, 13, 7);
  map.dither('stone', 17, 11, 3, 7, 0.5);
  map.rect('stoneDark', 4, 18, 18);
});

export const SIGN = drawn(46, 40, (map) => {
  for (const x of [8, 34]) {
    map.box('outline', 'wood', x, 22, 5, 18);
    map.column('woodLight', x + 1, 23, 16);
  }
  map.box('outline', 'woodLight', 1, 2, 44, 23);
  map.rect('brickPale', 2, 3, 42);
  map.rect('wood', 2, 22, 42, 2);
  map.box('wood', 'wall', 3, 5, 40, 16);
  map.rect('wallShade', 4, 19, 38);
  drawTextCentered(map, 'VILA', 23, 7, 'roofRedDark');
  drawTextCentered(map, 'DO SIM', 23, 13, 'roofRedDark');
  drawTextCentered(map, '♥', 10, 7, 'flowerRed');
  drawTextCentered(map, '♥', 37, 7, 'flowerRed');
  map.rect('outline', 21, 0, 5, 3);
  map.rect('gold', 22, 0, 3, 2);
});

export const FENCE = drawn(50, 17, (map) => {
  map.box('outline', 'white', 0, 6, 50, 4);
  map.box('outline', 'white', 0, 11, 50, 4);
  map.rect('whiteShade', 1, 8, 48);
  map.rect('whiteShade', 1, 13, 48);
  for (let x = 0; x < 50; x += 7) {
    map.rect('outline', x + 1, 1, 5, 16);
    map.rect('outline', x + 2, 0, 3);
    map.rect('white', x + 2, 2, 3, 14);
    map.dot('white', x + 3, 1);
    map.column('whiteShade', x + 4, 2, 14);
  }
});

/** Carrinho de pipoca: praça brasileira sem um destes não é praça. */
export const POPCORN_CART = drawn(40, 50, (map) => {
  map.box('outline', 'ironLight', 5, 8, 2, 20);
  map.box('outline', 'ironLight', 33, 8, 2, 20);
  for (let column = 0; column < 38; column += 1) {
    const tone: InkName = Math.floor(column / 5) % 2 === 0 ? 'roofRed' : 'white';
    const slope = Math.max(0, 5 - Math.min(column, 37 - column));
    map.column('outline', column + 1, slope, 11 - slope);
    map.column(tone, column + 1, slope + 1, 9 - slope - (column % 5 === 0 ? 1 : 0));
  }
  map.rect('outline', 1, 11, 38);
  map.box('outline', 'glass', 7, 12, 26, 16);
  map.rect('glassShade', 8, 13, 24, 2);
  for (let kernel = 0; kernel < 34; kernel += 1) {
    const x = 8 + ((kernel * 7) % 24);
    const y = 26 - Math.floor(kernel / 9) - ((kernel * 3) % 3);
    map.rect(kernel % 3 === 0 ? 'goldLight' : 'white', x, y, 2, 2);
  }
  map.rect('outline', 7, 28, 26);
  map.box('outline', 'roofRed', 4, 28, 32, 13);
  map.rect('roofRedLight', 5, 29, 30);
  map.rect('roofRedDark', 5, 38, 30, 2);
  drawTextCentered(map, '♥', 20, 32, 'white');
  map.box('outline', 'woodLight', 35, 30, 5, 3);
  for (const x of [8, 24]) {
    map.disc('outline', x, 39, 11);
    map.disc('ironLight', x + 1, 40, 9);
    map.disc('iron', x + 3, 42, 5);
    map.dot('gold', x + 5, 44);
  }
});

/** Luneta de mirante, daquelas de moedinha. */
export const TELESCOPE = drawn(24, 34, (map) => {
  map.box('outline', 'ironLight', 9, 14, 6, 16);
  map.column('iron', 12, 15, 14);
  map.box('outline', 'iron', 5, 29, 14, 5);
  map.rect('ironLight', 6, 30, 12);
  map.box('outline', 'roofBlue', 5, 4, 14, 11);
  map.rect('roofBlueLight', 6, 5, 12, 2);
  map.rect('roofBlueDark', 6, 12, 12, 2);
  map.box('outline', 'ironLight', 0, 5, 7, 8);
  map.rect('glass', 0, 7, 2, 4);
  map.box('outline', 'iron', 18, 7, 5, 5);
  map.rect('gold', 11, 8, 3, 2);
});

/** Caixote de prêmio com interrogação: ouro, cantos cortados e placa funda. */
export const PRIZE_BLOCK = drawn(18, 18, (map) => {
  map.rect('outline', 1, 0, 16, 18);
  map.rect('outline', 0, 1, 18, 16);
  map.rect('gold', 1, 1, 16, 16);
  map.rect('goldLight', 1, 1, 16, 2);
  map.rect('goldLight', 1, 1, 2, 16);
  map.rect('goldDark', 3, 15, 14, 2);
  map.rect('goldDark', 15, 3, 2, 14);
  for (const [x, y] of [
    [3, 3],
    [13, 3],
    [3, 13],
    [13, 13],
  ] as const) {
    map.rect('goldDeep', x, y, 2, 2);
    map.dot('goldLight', x, y);
  }
  const mark = ['.####.', '##..##', '....##', '...##.', '..##..', '......', '..##..', '..##..'];
  map.rows(mark, { '#': 'goldDeep' }, 7, 6);
  map.rows(mark, { '#': 'white' }, 6, 5);
});

export const BRICK_BLOCK = drawn(18, 18, (map) => {
  map.rect('outline', 1, 0, 16, 18);
  map.rect('outline', 0, 1, 18, 16);
  for (let row = 0; row < 4; row += 1) {
    const y = 1 + row * 4;
    map.rect('brickRed', 1, y, 16, 4);
    map.rect('brickLight', 1, y, 16);
    map.rect('brickDark', 1, y + 3, 16);
    for (const joint of row % 2 === 0 ? [8, 16] : [4, 12]) {
      map.column('brickDark', joint, y, 4);
      map.dot('brickPale', Math.min(joint + 1, 16), y);
    }
  }
});

const COIN_KEY: InkKey = { o: 'outline', g: 'gold', l: 'goldLight', d: 'goldDark', x: 'goldDeep' };

/** Moeda com coração, em quatro momentos do giro. */
export const COINS: readonly Pixmap[] = [
  [
    '...oooo...',
    '..olllgo..',
    '.ollgggdo.',
    'ollggggddo',
    'olgxgxggdo',
    'olxxxxxgdo',
    'olxxxxxgdo',
    'olgxxxggdo',
    'olggxgggdo',
    'olgggggddo',
    '.ogggggdo.',
    '..ogdddo..',
    '...oooo...',
  ],
  [
    '....oo....',
    '...olgo...',
    '..ollgdo..',
    '..olggdo..',
    '..olxgdo..',
    '..oxxxdo..',
    '..oxxxdo..',
    '..olxgdo..',
    '..olggdo..',
    '..olggdo..',
    '..olgddo..',
    '...ogdo...',
    '....oo....',
  ],
  [
    '....oo....',
    '....oo....',
    '...olgo...',
    '...olgo...',
    '...olgo...',
    '...olgo...',
    '...olgo...',
    '...olgo...',
    '...olgo...',
    '...olgo...',
    '...olgo...',
    '....oo....',
    '....oo....',
  ],
].map((rows) =>
  drawn(10, 13, (map) => {
    map.rows(rows, COIN_KEY, 0, 0);
  }),
);
