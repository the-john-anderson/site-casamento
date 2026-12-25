import { type Palette } from '../pixel-art';

/**
 * Paleta mestra dos 15 produtos. Em cada material, a letra maiúscula é a luz (que vem de cima, à
 * esquerda), a minúscula é o tom do meio e o número ou a terceira letra é a sombra.
 */
export const ITEM_PALETTE: Palette = {
  // contorno
  '#': '#1b1530',
  // branco
  '*': '#ffffff',
  // vermelho
  R: '#ff8474',
  r: '#e53a47',
  '1': '#97204a',
  // laranja
  O: '#ffb45c',
  o: '#f67d30',
  '2': '#b5472b',
  // amarelo
  Y: '#ffe882',
  y: '#ffc433',
  '3': '#cd8221',
  // verde
  G: '#a9e56c',
  g: '#4cb655',
  '4': '#22784f',
  // turquesa
  T: '#8ff2dc',
  t: '#37bdb4',
  '5': '#1d7b8d',
  // azul
  B: '#8ad0ff',
  b: '#3f89ec',
  '6': '#2a4bab',
  // violeta
  V: '#cbaaff',
  v: '#8b5de2',
  '7': '#52349c',
  // rosa
  P: '#ffbdd4',
  p: '#f8719f',
  '8': '#b53a79',
  // aço
  S: '#e2e9f8',
  s: '#a6b2d1',
  '9': '#67719c',
  // madeira
  W: '#de9d60',
  w: '#aa663b',
  '0': '#6c392c',
  // creme
  C: '#fff5df',
  c: '#f1d6aa',
  // plástico escuro
  N: '#6c6599',
  n: '#403868',
  // pele
  K: '#ffe0c9',
  k: '#f6b999',
  j: '#c57059',
};
