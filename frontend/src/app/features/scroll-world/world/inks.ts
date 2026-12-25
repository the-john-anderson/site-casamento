import { WORLD } from '../../../shared/art/world-palette';
import { luminance, mixColors, parseHex, type Rgb } from './color';

/** As três luzes do mundo: a cidade é desenhada uma vez e só troca de paleta, como no console. */
export const LIGHTS = ['day', 'dusk', 'night'] as const;
export type Light = (typeof LIGHTS)[number];

/** Uma cor só recebe a luz do momento. Três cores dizem à mão como o material fica em cada luz. */
type Shades = string | readonly [day: string, dusk: string, night: string];

const INKS = {
  outline: WORLD.ink,
  /** Contorno do que está ao fundo: mais claro que a tinta, para os noivos saltarem à frente. */
  outlineSoft: ['#6a4152', '#3d1c45', '#17123a'],
  shadow: ['#8a5a4a', '#4a2450', '#1b1640'],

  cloud: ['#ffffff', '#ffc9a0', '#4a3f86'],
  cloudShade: ['#d3ecfc', '#e8799a', '#3a3070'],
  cloudEdge: ['#a4d2f2', '#a44f92', '#2d2459'],

  farBack: ['#a9d3f3', '#c25a86', '#3a2c6c'],
  farBackLit: ['#c3e2f8', '#dd7488', '#45367a'],
  farFront: ['#86b7e4', '#8b3d82', '#2a2058'],
  farFrontLit: ['#9cc7ec', '#a24c88', '#332867'],
  farWindow: ['#d8effc', '#ffd98a', '#ffdf8f'],

  sea: ['#3f9fe2', '#a8487f', '#1f1a4d'],
  seaDeep: ['#3189d2', '#873a7e', '#1a1544'],
  seaLight: ['#7cc8f5', '#ff9a62', '#4a3f92'],
  seaFoam: ['#d6f1ff', '#ffd98a', '#8f7fd0'],

  wall: WORLD.wall,
  wallShade: WORLD.wallShade,
  wallDark: '#c79f74',
  rose: '#ffd6c9',
  roseShade: '#eaa99f',
  mint: '#dcf3df',
  mintShade: '#a9d3b4',
  sky: '#dbeeff',
  skyShade: '#a8c8e8',

  roofRedLight: '#ff8a68',
  roofRed: WORLD.roofRed,
  roofRedDark: WORLD.roofRedDark,
  roofBlueLight: '#86adff',
  roofBlue: WORLD.roofBlue,
  roofBlueDark: WORLD.roofBlueDark,
  roofGreenLight: '#86d67c',
  roofGreen: WORLD.roofGreen,
  roofGreenDark: WORLD.roofGreenDark,
  roofGoldLight: '#ffe08a',
  roofGold: '#f0ac3c',
  roofGoldDark: '#b8701f',

  wood: WORLD.wood,
  woodLight: '#b97a48',
  woodDark: WORLD.woodDark,
  iron: WORLD.iron,
  ironLight: WORLD.ironLight,
  stoneLight: '#f4ead0',
  stone: WORLD.stone,
  stoneShade: WORLD.stoneShade,
  stoneDark: '#8c7a5c',

  brickLight: WORLD.brickLight,
  brick: WORLD.brick,
  brickDark: WORLD.brickDark,
  brickPale: '#f7d3a0',
  brickRed: '#c9764c',

  white: '#ffffff',
  whiteShade: '#d9dcee',
  gold: WORLD.gold,
  goldLight: '#fff1a6',
  goldDark: WORLD.goldDark,
  goldDeep: '#9a5f12',

  leafLight: '#8fdc68',
  leaf: WORLD.leaf,
  leafDark: WORLD.leafDark,
  flowerRed: WORLD.flowerRed,
  flowerPink: WORLD.flowerPink,
  flowerWhite: '#fff4f0',
  flowerYellow: '#ffdf5a',

  /** Vidros e lampiões acendem no fim da tarde: não recebem a sombra da noite. */
  glass: ['#8ed4f8', '#ffd27a', '#ffdc86'],
  glassShine: ['#e8f9ff', '#fff3c4', '#fff6d0'],
  glassShade: ['#56a5dc', '#f59a4a', '#f2a24e'],
  lamp: ['#e6f4fb', WORLD.lanternCore, WORLD.lanternCore],
  lampShade: ['#b4cfe0', WORLD.lantern, WORLD.lantern],

  /** Pedra iluminada pelas lanternas do altar: quente e legível sob o céu noturno. */
  altarLight: ['#fff6e4', '#ffe2c2', '#f4e6de'],
  altarStone: ['#efe0c2', '#d9ad9c', '#c6b2dc'],
  altarShade: ['#cab490', '#a46f7e', '#8673b0'],
  altarDark: ['#967f62', '#6a405d', '#4c3e78'],

  /** Flores e folhagem sob a luz quente do altar à noite. */
  altarLeaf: [WORLD.leaf, '#69a25e', '#58a868'],
  altarLeafLight: ['#8fdc68', '#98cc7a', '#8ce08e'],
  altarLeafDark: [WORLD.leafDark, '#366544', '#2c6848'],
  altarRose: [WORLD.flowerRed, '#ff6872', '#ff647c'],
  altarPink: [WORLD.flowerPink, '#ff99bc', '#ffa0cc'],
  altarBlossom: ['#fff4f0', '#ffebd8', '#fff0ec'],

  /** Bandeirinhas festivas e vitral do altar: brilham na noite da festa. */
  buntingRed: [WORLD.flowerRed, '#ff6872', '#ff6478'],
  buntingGold: [WORLD.gold, '#ffcf54', '#ffd859'],
  buntingCyan: ['#56c4ff', '#72c2ff', '#74d6ff'],
  buntingPink: [WORLD.flowerPink, '#ff99bc', '#ff9ac4'],
  buntingGreen: ['#65d46e', '#76c978', '#78df82'],
  heartGlow: ['#ff5d6c', '#ff6e82', '#ff6f8c'],
  heartGlowLight: ['#ffc2d4', '#ffd0de', '#ffe2ec'],
} satisfies Record<string, Shades>;

export type InkName = keyof typeof INKS;

const NAMES = Object.keys(INKS) as InkName[];

/** Número de cada cor na imagem indexada. O zero é o transparente. */
export const INK_INDEX = Object.fromEntries(
  NAMES.map((name, index) => [name, index + 1]),
) as Readonly<Record<InkName, number>>;

const tables = new Map<Light, Uint32Array>();

/** Cor de cada número sob uma luz, na ordem de bytes do ImageData. */
export function inkTable(light: Light): Uint32Array {
  const known = tables.get(light);
  if (known) {
    return known;
  }
  const bytes = new Uint8Array((NAMES.length + 1) * 4);
  NAMES.forEach((name, index) => {
    bytes.set([...inkColor(name, light), 255], (index + 1) * 4);
  });
  const table = new Uint32Array(bytes.buffer);
  tables.set(light, table);
  return table;
}

export function inkColor(name: InkName, light: Light): Rgb {
  const shades: Shades = INKS[name];
  return typeof shades === 'string'
    ? relight(parseHex(shades), light)
    : parseHex(shades[LIGHTS.indexOf(light)] ?? shades[0]);
}

interface Ambience {
  readonly tint: Rgb;
  readonly shadow: Rgb;
  /** Quanto as cores escuras afundam na sombra e quanto as claras também vão junto. */
  readonly depth: number;
  readonly veil: number;
}

const AMBIENCE: Readonly<Record<Exclude<Light, 'day'>, Ambience>> = {
  dusk: { tint: [250, 172, 168], shadow: [70, 30, 96], depth: 0.34, veil: 0.1 },
  night: { tint: [122, 112, 186], shadow: [26, 20, 70], depth: 0.3, veil: 0.12 },
};

/** O que a luz do entardecer e a da noite fazem com uma cor vista de dia. */
export function relight(color: Rgb, light: Light, strength = 1): Rgb {
  if (light === 'day') {
    return color;
  }
  const { tint, shadow, depth, veil } = AMBIENCE[light];
  const lit = color.map((channel, index) => (channel * (tint[index] ?? 255)) / 255);
  const [red = 0, green = 0, blue = 0] = lit;
  const shaded = mixColors([red, green, blue], shadow, veil + depth * (1 - luminance(color)));
  return mixColors(color, shaded, strength);
}
