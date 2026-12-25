import { drawn, type InkKey, type Pixmap } from './pixmap';

const KEY: InkKey = {
  o: 'outline',
  r: 'flowerRed',
  p: 'flowerPink',
  w: 'white',
  d: 'roofRedDark',
  g: 'gold',
  l: 'goldLight',
};

function sprite(rows: readonly string[]): Pixmap {
  return drawn(rows[0]?.length ?? 0, rows.length, (map) => {
    map.rows(rows, KEY, 0, 0);
  });
}

/** Coração em três tamanhos: ele cresce em degraus, sem quadro borrado no meio. */
export const HEARTS = [
  sprite(['.oo.oo.', 'orwrrro', 'orrrrdo', '.orrdo.', '..odo..', '...o...']),
  sprite([
    '..ooo.ooo..',
    '.orrrorrro.',
    'orpwrrrrrdo',
    'orwprrrrrdo',
    'orprrrrrddo',
    '.orrrrrddo.',
    '..orrrddo..',
    '...orddo...',
    '....odo....',
    '.....o.....',
  ]),
  sprite([
    '...oooo.....oooo...',
    '..orrrro...orrrro..',
    '.orpprrro.orrrrrdo.',
    'orpwwprrrorrrrrrrdo',
    'orpwpprrrrrrrrrrrdo',
    'orpprrrrrrrrrrrrrdo',
    'orprrrrrrrrrrrrrddo',
    'orrrrrrrrrrrrrrrddo',
    '.orrrrrrrrrrrrrddo.',
    '..orrrrrrrrrrrddo..',
    '...orrrrrrrrrddo...',
    '....orrrrrrrddo....',
    '.....orrrrrddo.....',
    '......orrrddo......',
    '.......orddo.......',
    '........odo........',
    '.........o.........',
  ]),
] as const;

function balloon(content: (map: Pixmap) => void): Pixmap {
  return drawn(21, 22, (map) => {
    map.disc('outline', 0, 0, 21, 18);
    map.disc('white', 1, 1, 19, 16);
    map.disc('whiteShade', 3, 11, 15, 5);
    map.disc('white', 2, 2, 17, 12);
    map.rows(['owwwo', '.owwo', '.owo.', '..oo.', '...o.'], KEY, 5, 16);
    content(map);
  });
}

/** Balões de emoção da Laila, na ordem: susto e resposta. */
export const BALLOONS = [
  balloon((map) => {
    map.rect('roofRed', 9, 3, 3, 7);
    map.rect('roofRedDark', 11, 4, 1, 6);
    map.rect('roofRed', 9, 12, 3, 2);
  }),
  balloon((map) => {
    map.rows(
      [
        '.rrr.rrr.',
        'rpwrrrrrd',
        'rwprrrrrd',
        'rrrrrrrdd',
        '.rrrrrdd.',
        '..rrrdd..',
        '...rdd...',
        '....d....',
      ],
      KEY,
      6,
      5,
    );
  }),
] as const;

/** Brilho de quatro pontas, do menor para o maior. */
export const GLINTS = [
  sprite(['.l.', 'lwl', '.l.']),
  sprite(['..l..', '..w..', 'lwwwl', '..w..', '..l..']),
  sprite([
    '....g....',
    '....l....',
    '....w....',
    '...lwl...',
    'glwwwwwlg',
    '...lwl...',
    '....w....',
    '....l....',
    '....g....',
  ]),
] as const;

/** Lua crescente 16-bit para a noite do altar. */
export const MOON = sprite([
  '....gggg....',
  '..ggllllg...',
  '.gllwwll....',
  'glwwwl......',
  'glwwl.......',
  'glwwl.......',
  'glwwl.......',
  'glwwwl......',
  '.gllwwll....',
  '..ggllllg...',
  '....gggg....',
]);

/** Sombra dos noivos no chão. */
export const SHADOW = drawn(28, 6, (map) => {
  map.disc('outline', 0, 0, 28, 6);
});
