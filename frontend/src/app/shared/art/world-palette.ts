/**
 * Cores do mundo da história: cidade de RPG de dia, no pôr do sol e na noite da festa. O canvas do
 * hero e a tela PRESS START usam as mesmas, para as duas cenas parecerem o mesmo jogo.
 */
export const WORLD = {
  ink: '#1b1530',

  dayZenith: '#2f8fe6',
  daySky: '#56b6f7',
  dayHorizon: '#b9e8ff',
  cloud: '#ffffff',
  cloudShade: '#cfe9fb',
  cloudEdge: '#9cc9ec',

  duskZenith: '#2b1b5a',
  duskHigh: '#5c2f86',
  duskMid: '#b0447f',
  duskLow: '#f0705a',
  duskHorizon: '#ffb14d',
  duskSun: '#ffe08a',

  nightZenith: '#151130',
  nightSky: '#241c4f',
  nightHorizon: '#5c3478',
  star: '#fff6d5',

  brickLight: '#eebd82',
  brick: '#d4945a',
  brickDark: '#a5683a',
  stone: '#ded0ae',
  stoneShade: '#b9a67f',

  wall: '#fff1d6',
  wallShade: '#e2c79b',
  roofRed: '#e0483e',
  roofRedDark: '#a32a2c',
  roofBlue: '#3f6fd8',
  roofBlueDark: '#27479a',
  roofGreen: '#3fa35a',
  roofGreenDark: '#256b3c',

  wood: '#8a5230',
  woodDark: '#5b331f',
  iron: '#3a3f58',
  ironLight: '#6b7396',

  lanternCore: '#fff3b8',
  lantern: '#ffd166',
  lanternGlow: '#ff9d4d',
  gold: '#ffd23f',
  goldDark: '#d99a1c',

  flowerRed: '#ff5d6c',
  flowerPink: '#ff93b4',
  leaf: '#56b34a',
  leafDark: '#2f7a3a',

  /** Igual a `--md-surface`: a noite da história termina no fundo do site. */
  siteIndigo: '#1c1838',
} as const;

export type WorldColor = keyof typeof WORLD;
