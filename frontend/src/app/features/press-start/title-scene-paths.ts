import { type WorldColor } from '../../shared/art/world-palette';

/**
 * Cena do PRESS START em uma grade de 540x216 pixels: um traçado por cor, em faixas de cima para baixo.
 * Casas e nuvens são desenhadas uma vez e repetidas no lugar de cada uma.
 */
export interface ScenePath {
  readonly tone: WorldColor;
  readonly d: string;
}

/** Cores que mudam de casa para casa. */
export type RoofTone = 'roof' | 'roofDark' | 'ridge';

export interface HousePath {
  readonly tone: RoofTone | WorldColor;
  readonly d: string;
}

export interface HousePlace {
  readonly x: number;
  readonly shape: keyof typeof HOUSE_SHAPES;
  readonly roof: keyof typeof ROOFS;
}

export interface CloudPlace {
  readonly x: number;
  readonly y: number;
  readonly shape: keyof typeof CLOUD_SHAPES;
  readonly drift: 1 | -1;
}

export interface BrickStroke extends ScenePath {
  readonly size: number;
  readonly dash: string;
}

export const SCENE = { width: 540, height: 216 } as const;

/** Canto do quadro do John; o da Laila começa logo à direita. */
export const COUPLE_AT = { x: 238, y: 152 } as const;

export const SKY: readonly ScenePath[] = [
  { tone: 'duskZenith', d: 'M0 0h540v60h-540z' },
  { tone: 'duskHigh', d: 'M0 60h540v56h-540z' },
  { tone: 'duskMid', d: 'M0 116h540v32h-540z' },
  {
    tone: 'duskLow',
    d: 'M0 148h540v1h-540zM0 149h264v1h-264zM276 149h264v1h-264zM0 150h259v1h-259zM281 150h259v1h-259zM0 151h256v1h-256zM284 151h256v1h-256zM0 152h253v1h-253zM287 152h253v1h-253zM0 153h251v1h-251zM289 153h251v1h-251zM0 154h249v1h-249zM291 154h249v1h-249zM0 155h247v1h-247zM293 155h247v1h-247zM0 156h245v1h-245zM295 156h245v1h-245zM0 157h228v1h-228zM315 157h225v1h-225zM0 158h234v1h-234zM298 158h242v1h-242zM0 159h241v1h-241zM299 159h241v1h-241zM0 160h240v1h-240zM300 160h240v1h-240z',
  },
  {
    tone: 'duskSun',
    d: 'M264 149h12v1h-12zM259 150h22v1h-22zM256 151h28v1h-28zM253 152h34v1h-34zM251 153h38v1h-38zM249 154h42v1h-42zM247 155h46v1h-46zM245 156h50v1h-50zM252 157h41v1h-41zM246 158h52v1h-52zM241 159h58v1h-58zM240 160h60v1h-60zM239 161h62v1h-62zM237 162h66v1h-66zM236 163h68v1h-68zM236 164h54v1h-54zM244 165h54v1h-54zM234 166h72v1h-72zM233 167h74v1h-74zM232 168h76v2h-76zM231 170h78v1h-78zM230 171h80v1h-80z',
  },
  {
    tone: 'duskHorizon',
    d: 'M228 157h24v1h-24zM293 157h22v1h-22zM234 158h12v1h-12zM0 161h239v1h-239zM301 161h239v1h-239zM0 162h237v1h-237zM303 162h237v1h-237zM0 163h236v2h-236zM304 163h236v1h-236zM290 164h250v1h-250zM0 165h244v1h-244zM298 165h242v1h-242zM0 166h234v1h-234zM306 166h234v1h-234zM0 167h233v1h-233zM307 167h233v1h-233zM0 168h232v2h-232zM308 168h232v2h-232zM0 170h231v1h-231zM309 170h231v1h-231zM0 171h230v1h-230zM310 171h230v1h-230z',
  },
];

/** Prédios ao longe, contra o sol. */
export const SKYLINE: readonly ScenePath[] = [
  {
    tone: 'duskHigh',
    d: 'M335 135h2v2h-2zM334 137h4v1h-4zM335 138h2v4h-2zM334 142h4v1h-4zM46 143h2v1h-2zM333 143h6v1h-6zM45 144h4v1h-4zM332 144h8v1h-8zM458 144h2v1h-2zM44 145h6v1h-6zM215 145h3v1h-3zM331 145h10v1h-10zM457 145h4v1h-4zM43 146h8v1h-8zM214 146h5v1h-5zM330 146h12v1h-12zM456 146h6v1h-6zM42 147h10v1h-10zM148 147h2v1h-2zM213 147h7v1h-7zM329 147h14v1h-14zM455 147h8v1h-8zM41 148h12v1h-12zM146 148h6v1h-6zM212 148h9v1h-9zM330 148h12v4h-12zM454 148h10v1h-10zM16 149h4v1h-4zM40 149h14v1h-14zM144 149h10v1h-10zM211 149h11v1h-11zM400 149h4v1h-4zM453 149h12v1h-12zM520 149h2v1h-2zM14 150h8v1h-8zM39 150h16v1h-16zM94 150h2v1h-2zM142 150h14v1h-14zM212 150h9v4h-9zM398 150h8v1h-8zM452 150h14v1h-14zM518 150h6v1h-6zM12 151h12v1h-12zM40 151h14v4h-14zM92 151h6v1h-6zM140 151h18v6h-18zM202 151h4v1h-4zM396 151h12v1h-12zM451 151h16v1h-16zM516 151h10v1h-10zM10 152h16v1h-16zM90 152h10v1h-10zM200 152h8v1h-8zM319 152h10v4h-10zM330 152h3v3h-3zM335 152h3v3h-3zM340 152h2v3h-2zM394 152h16v1h-16zM452 152h14v4h-14zM514 152h14v1h-14zM8 153h20v6h-20zM88 153h14v1h-14zM198 153h12v1h-12zM308 153h5v1h-5zM392 153h20v6h-20zM512 153h18v1h-18zM86 154h18v1h-18zM196 154h19v3h-19zM217 154h4v3h-4zM306 154h9v1h-9zM510 154h22v6h-22zM40 155h3v3h-3zM45 155h3v3h-3zM50 155h4v3h-4zM84 155h22v6h-22zM304 155h13v1h-13zM330 155h12v17h-12zM302 156h27v1h-27zM452 156h3v3h-3zM457 156h3v3h-3zM462 156h4v3h-4zM140 157h3v3h-3zM145 157h3v3h-3zM150 157h3v3h-3zM155 157h3v3h-3zM196 157h25v1h-25zM302 157h20v3h-20zM324 157h5v3h-5zM40 158h14v14h-14zM196 158h41v2h-41zM8 159h3v3h-3zM13 159h3v3h-3zM18 159h3v3h-3zM23 159h5v3h-5zM392 159h3v3h-3zM397 159h3v3h-3zM402 159h3v3h-3zM407 159h5v3h-5zM452 159h14v13h-14zM140 160h18v12h-18zM196 160h3v3h-3zM201 160h3v3h-3zM206 160h31v3h-31zM302 160h27v2h-27zM510 160h3v3h-3zM515 160h3v3h-3zM520 160h3v3h-3zM525 160h3v3h-3zM530 160h2v3h-2zM84 161h3v3h-3zM89 161h3v3h-3zM94 161h3v3h-3zM99 161h3v3h-3zM104 161h2v3h-2zM8 162h20v10h-20zM302 162h3v3h-3zM307 162h3v3h-3zM312 162h3v3h-3zM317 162h12v3h-12zM392 162h20v10h-20zM196 163h28v3h-28zM226 163h3v3h-3zM231 163h6v3h-6zM510 163h22v9h-22zM84 164h22v8h-22zM302 165h27v7h-27zM196 166h41v6h-41z',
  },
  {
    tone: 'duskSun',
    d: 'M333 152h2v3h-2zM338 152h2v3h-2zM215 154h2v3h-2zM43 155h2v3h-2zM48 155h2v3h-2zM455 156h2v3h-2zM460 156h2v3h-2zM143 157h2v3h-2zM148 157h2v3h-2zM153 157h2v3h-2zM322 157h2v3h-2zM11 159h2v3h-2zM16 159h2v3h-2zM21 159h2v3h-2zM395 159h2v3h-2zM400 159h2v3h-2zM405 159h2v3h-2zM199 160h2v3h-2zM204 160h2v3h-2zM513 160h2v3h-2zM518 160h2v3h-2zM523 160h2v3h-2zM528 160h2v3h-2zM87 161h2v3h-2zM92 161h2v3h-2zM97 161h2v3h-2zM102 161h2v3h-2zM305 162h2v3h-2zM310 162h2v3h-2zM315 162h2v3h-2zM224 163h2v3h-2zM229 163h2v3h-2z',
  },
];

export const STARS =
  'M12 14h1v1h-1zM47 33h1v1h-1zM88 9h1v1h-1zM131 40h1v1h-1zM163 18h1v1h-1zM206 7h1v1h-1zM229 13h1v1h-1zM262 6h1v1h-1zM301 11h1v1h-1zM318 19h1v1h-1zM347 8h1v1h-1zM389 28h1v1h-1zM421 12h1v1h-1zM455 39h1v1h-1zM497 17h1v1h-1zM529 34h1v1h-1zM66 52h1v1h-1zM446 50h1v1h-1z';

export const CLOUD_SHAPES = {
  large: [
    {
      tone: 'duskSun',
      d: 'M14 0h5v1h-5zM11 1h3v1h-3zM19 1h2v1h-2zM6 2h3v1h-3zM10 2h1v1h-1zM21 2h1v1h-1zM23 2h4v1h-4zM4 3h2v1h-2zM9 3h1v1h-1zM22 3h1v1h-1zM27 3h2v1h-2zM3 4h1v1h-1zM29 4h2v1h-2zM1 5h2v1h-2zM31 5h2v1h-2zM0 6h1v1h-1zM33 6h1v1h-1z',
    },
    {
      tone: 'flowerPink',
      d: 'M14 1h5v1h-5zM11 2h10v1h-10zM6 3h3v1h-3zM10 3h12v1h-12zM23 3h4v1h-4zM4 4h25v1h-25zM3 5h28v1h-28zM1 6h32v1h-32zM0 7h3v1h-3zM5 7h6v1h-6zM15 7h7v1h-7zM25 7h5v1h-5zM32 7h2v1h-2z',
    },
    {
      tone: 'duskMid',
      d: 'M3 7h2v1h-2zM11 7h4v1h-4zM22 7h3v1h-3zM30 7h2v1h-2zM1 8h31v1h-31zM4 9h7v1h-7zM15 9h9v1h-9zM27 9h3v1h-3z',
    },
  ],
  small: [
    {
      tone: 'duskSun',
      d: 'M7 0h4v1h-4zM3 1h4v1h-4zM11 1h2v1h-2zM1 2h2v1h-2zM13 2h3v1h-3zM0 3h1v1h-1zM16 3h2v1h-2zM18 4h1v1h-1z',
    },
    {
      tone: 'flowerPink',
      d: 'M7 1h4v1h-4zM3 2h10v1h-10zM1 3h15v1h-15zM0 4h3v1h-3zM5 4h5v1h-5zM13 4h5v1h-5z',
    },
    { tone: 'duskMid', d: 'M3 4h2v1h-2zM10 4h3v1h-3zM1 5h16v1h-16z' },
  ],
} as const satisfies Record<string, readonly ScenePath[]>;

/** `drift`: para que lado a nuvem começa a andar. */
export const CLOUDS: readonly CloudPlace[] = [
  { x: 92, y: 70, shape: 'large', drift: 1 },
  { x: 150, y: 102, shape: 'small', drift: -1 },
  { x: 30, y: 100, shape: 'small', drift: 1 },
  { x: 126, y: 42, shape: 'small', drift: 1 },
  { x: 404, y: 64, shape: 'large', drift: -1 },
  { x: 372, y: 98, shape: 'small', drift: 1 },
  { x: 478, y: 96, shape: 'small', drift: -1 },
  { x: 388, y: 38, shape: 'small', drift: -1 },
  { x: 206, y: 118, shape: 'small', drift: -1 },
  { x: 313, y: 122, shape: 'small', drift: 1 },
];

export const PLAZA: readonly ScenePath[] = [
  { tone: 'stoneShade', d: 'M0 172h540v1h-540z' },
  { tone: 'stone', d: 'M0 173h540v2h-540z' },
  {
    tone: 'brickDark',
    d: 'M0 175h540v1h-540zM0 179h540v1h-540zM0 184h540v1h-540zM0 189h540v1h-540zM0 195h540v1h-540zM0 201h540v1h-540zM0 208h540v1h-540zM0 215h540v1h-540z',
  },
  {
    tone: 'brick',
    d: 'M0 176h540v3h-540zM0 180h540v4h-540zM0 185h540v4h-540zM0 190h540v5h-540zM0 196h540v5h-540zM0 202h540v6h-540zM0 209h540v6h-540z',
  },
];

/** Fiadas de tijolo em linhas tracejadas: crescem perto de quem olha, e a praça parece chão. */
export const BRICKS: readonly BrickStroke[] = [
  { tone: 'brickLight', d: 'M20 177.5H540', size: 3, dash: '9 81' },
  { tone: 'brickLight', d: 'M-10 176.5H540', size: 1, dash: '9 1 9 11' },
  { tone: 'brickDark', d: 'M-1 177.5H540', size: 3, dash: '1 9' },
  { tone: 'brickLight', d: 'M48 182H540', size: 4, dash: '11 97' },
  { tone: 'brickLight', d: 'M0 180.5H540', size: 1, dash: '11 1 11 13' },
  { tone: 'brickDark', d: 'M-1 182H540', size: 4, dash: '1 11' },
  { tone: 'brickLight', d: 'M88 187H540', size: 4, dash: '13 113' },
  { tone: 'brickLight', d: 'M18 185.5H540', size: 1, dash: '13 1 13 15' },
  { tone: 'brickDark', d: 'M3 187H540', size: 4, dash: '1 13' },
  { tone: 'brickLight', d: 'M54 192.5H540', size: 5, dash: '15 129' },
  { tone: 'brickLight', d: 'M-10 190.5H540', size: 1, dash: '15 1 15 17' },
  { tone: 'brickDark', d: 'M5 192.5H540', size: 5, dash: '1 15' },
  { tone: 'brickLight', d: 'M90 198.5H540', size: 5, dash: '17 145' },
  { tone: 'brickLight', d: 'M0 196.5H540', size: 1, dash: '17 1 17 19' },
  { tone: 'brickDark', d: 'M-1 198.5H540', size: 5, dash: '1 17' },
  { tone: 'brickLight', d: 'M40 205H540', size: 6, dash: '19 161' },
  { tone: 'brickLight', d: 'M20 202.5H540', size: 1, dash: '19 1 19 21' },
  { tone: 'brickDark', d: 'M-1 205H540', size: 6, dash: '1 19' },
  { tone: 'brickLight', d: 'M94 212H540', size: 6, dash: '21 177' },
  { tone: 'brickLight', d: 'M-16 209.5H540', size: 1, dash: '21 1 21 23' },
  { tone: 'brickDark', d: 'M5 212H540', size: 6, dash: '1 21' },
];

export const HOUSE_SHAPES = {
  cottage: [
    {
      tone: 'ink',
      d: 'M34 126h9v1h-9zM34 127h1v5h-1zM42 127h1v5h-1zM2 132h46v1h-46zM2 133h1v1h-1zM47 133h1v1h-1zM1 134h1v2h-1zM48 134h1v2h-1zM0 136h1v2h-1zM49 136h1v2h-1zM-1 138h1v2h-1zM50 138h1v2h-1zM-2 140h1v2h-1zM51 140h1v2h-1zM-3 142h1v7h-1zM52 142h1v7h-1zM-3 149h56v1h-56zM0 150h1v23h-1zM49 150h1v23h-1zM22 160h7v1h-7zM21 161h1v1h-1zM29 161h1v1h-1zM20 162h1v11h-1zM30 162h1v11h-1zM0 173h18v1h-18zM33 173h17v1h-17z',
    },
    { tone: 'stone', d: 'M35 127h7v1h-7zM1 170h19v1h-19zM31 170h18v1h-18zM18 173h15v2h-15z' },
    { tone: 'brick', d: 'M35 128h5v3h-5z' },
    { tone: 'brickDark', d: 'M40 128h2v3h-2zM35 131h7v1h-7z' },
    {
      tone: 'roof',
      d: 'M3 133h1v1h-1zM38 133h1v1h-1zM2 134h2v2h-2zM5 134h5v2h-5zM11 134h5v2h-5zM17 134h5v2h-5zM23 134h5v2h-5zM29 134h5v2h-5zM35 134h5v2h-5zM1 137h5v1h-5zM7 137h5v1h-5zM13 137h5v1h-5zM19 137h5v1h-5zM25 137h5v1h-5zM31 137h5v1h-5zM37 137h4v1h-4zM0 138h5v2h-5zM6 138h5v2h-5zM12 138h5v2h-5zM18 138h5v2h-5zM24 138h5v2h-5zM30 138h5v2h-5zM36 138h5v2h-5zM-1 141h2v1h-2zM2 141h5v1h-5zM8 141h5v1h-5zM14 141h5v1h-5zM20 141h5v1h-5zM26 141h5v1h-5zM32 141h5v1h-5zM38 141h5v1h-5zM-2 142h2v2h-2zM1 142h5v2h-5zM7 142h5v2h-5zM13 142h5v2h-5zM19 142h5v2h-5zM25 142h5v2h-5zM31 142h5v2h-5zM37 142h5v2h-5zM43 142h1v2h-1zM-2 145h5v3h-5zM4 145h5v3h-5zM10 145h5v3h-5zM16 145h5v3h-5zM22 145h5v3h-5zM28 145h5v3h-5zM34 145h5v3h-5zM40 145h4v3h-4z',
    },
    { tone: 'ridge', d: 'M4 133h34v1h-34z' },
    {
      tone: 'roofDark',
      d: 'M39 133h8v1h-8zM4 134h1v2h-1zM10 134h1v2h-1zM16 134h1v2h-1zM22 134h1v2h-1zM28 134h1v2h-1zM34 134h1v2h-1zM40 134h8v2h-8zM1 136h48v1h-48zM6 137h1v1h-1zM12 137h1v1h-1zM18 137h1v1h-1zM24 137h1v1h-1zM30 137h1v1h-1zM36 137h1v1h-1zM41 137h8v1h-8zM5 138h1v2h-1zM11 138h1v2h-1zM17 138h1v2h-1zM23 138h1v2h-1zM29 138h1v2h-1zM35 138h1v2h-1zM41 138h9v2h-9zM-1 140h52v1h-52zM1 141h1v1h-1zM7 141h1v1h-1zM13 141h1v1h-1zM19 141h1v1h-1zM25 141h1v1h-1zM31 141h1v1h-1zM37 141h1v1h-1zM43 141h8v1h-8zM0 142h1v2h-1zM6 142h1v2h-1zM12 142h1v2h-1zM18 142h1v2h-1zM24 142h1v2h-1zM30 142h1v2h-1zM36 142h1v2h-1zM42 142h1v2h-1zM44 142h8v2h-8zM-2 144h54v1h-54zM3 145h1v3h-1zM9 145h1v3h-1zM15 145h1v3h-1zM21 145h1v3h-1zM27 145h1v3h-1zM33 145h1v3h-1zM39 145h1v3h-1zM44 145h8v3h-8zM-2 148h54v1h-54z',
    },
    { tone: 'wallShade', d: 'M1 150h48v3h-48zM45 153h4v9h-4zM46 162h3v5h-3zM45 167h4v3h-4z' },
    {
      tone: 'wall',
      d: 'M1 153h44v2h-44zM1 155h4v8h-4zM14 155h22v5h-22zM14 160h8v1h-8zM29 160h7v1h-7zM14 161h7v1h-7zM30 161h6v1h-6zM15 162h5v5h-5zM31 162h5v1h-5zM1 163h3v4h-3zM31 163h4v4h-4zM1 167h19v3h-19zM31 167h14v3h-14z',
    },
    {
      tone: 'woodDark',
      d: 'M5 155h9v1h-9zM36 155h9v1h-9zM5 156h1v6h-1zM13 156h1v6h-1zM36 156h1v6h-1zM44 156h1v6h-1zM6 162h2v1h-2zM9 162h2v1h-2zM12 162h2v1h-2zM37 162h2v1h-2zM40 162h2v1h-2zM43 162h2v1h-2zM25 163h1v10h-1zM4 164h1v2h-1zM14 164h1v2h-1zM35 164h1v2h-1zM45 164h1v2h-1zM4 166h11v1h-11zM35 166h11v1h-11z',
    },
    {
      tone: 'lantern',
      d: 'M7 156h2v1h-2zM10 156h2v1h-2zM38 156h2v1h-2zM41 156h2v1h-2zM10 158h2v1h-2zM41 158h2v1h-2zM7 160h2v2h-2zM10 160h2v1h-2zM38 160h2v2h-2zM41 160h2v1h-2zM22 163h2v1h-2zM27 163h2v1h-2zM22 164h1v1h-1zM28 164h1v1h-1zM22 165h2v1h-2zM27 165h2v1h-2z',
    },
    {
      tone: 'lanternCore',
      d: 'M7 157h2v2h-2zM10 157h2v1h-2zM38 157h2v2h-2zM41 157h2v1h-2zM23 164h1v1h-1zM27 164h1v1h-1z',
    },
    {
      tone: 'wood',
      d: 'M6 156h1v3h-1zM9 156h1v3h-1zM12 156h1v3h-1zM37 156h1v3h-1zM40 156h1v3h-1zM43 156h1v3h-1zM6 159h7v1h-7zM37 159h7v1h-7zM6 160h1v2h-1zM9 160h1v2h-1zM12 160h1v2h-1zM37 160h1v2h-1zM40 160h1v2h-1zM43 160h1v2h-1zM22 161h7v1h-7zM21 162h9v1h-9zM21 163h1v3h-1zM24 163h1v3h-1zM26 163h1v3h-1zM29 163h1v3h-1zM5 164h9v2h-9zM36 164h9v2h-9zM21 166h4v7h-4zM26 166h4v2h-4zM26 168h1v1h-1zM29 168h1v1h-1zM26 169h4v4h-4z',
    },
    { tone: 'lanternGlow', d: 'M10 161h2v1h-2zM41 161h2v1h-2z' },
    { tone: 'flowerRed', d: 'M5 162h1v1h-1zM14 162h1v1h-1zM36 162h1v1h-1zM45 162h1v1h-1z' },
    { tone: 'flowerPink', d: 'M8 162h1v1h-1zM39 162h1v1h-1z' },
    { tone: 'star', d: 'M11 162h1v1h-1zM42 162h1v1h-1z' },
    {
      tone: 'leafDark',
      d: 'M4 163h1v1h-1zM6 163h1v1h-1zM8 163h1v1h-1zM10 163h1v1h-1zM12 163h1v1h-1zM14 163h1v1h-1zM35 163h1v1h-1zM37 163h1v1h-1zM39 163h1v1h-1zM41 163h1v1h-1zM43 163h1v1h-1zM45 163h1v1h-1z',
    },
    {
      tone: 'leaf',
      d: 'M5 163h1v1h-1zM7 163h1v1h-1zM9 163h1v1h-1zM11 163h1v1h-1zM13 163h1v1h-1zM36 163h1v1h-1zM38 163h1v1h-1zM40 163h1v1h-1zM42 163h1v1h-1zM44 163h1v1h-1z',
    },
    { tone: 'gold', d: 'M27 168h1v1h-1z' },
    { tone: 'goldDark', d: 'M28 168h1v1h-1z' },
    { tone: 'stoneShade', d: 'M1 171h19v2h-19zM31 171h18v2h-18zM18 175h15v1h-15z' },
  ],
  villa: [
    {
      tone: 'ink',
      d: 'M8 123h9v1h-9zM8 124h1v5h-1zM16 124h1v5h-1zM2 129h50v1h-50zM2 130h1v1h-1zM51 130h1v1h-1zM1 131h1v2h-1zM52 131h1v2h-1zM0 133h1v2h-1zM53 133h1v2h-1zM-1 135h1v2h-1zM54 135h1v2h-1zM-2 137h1v2h-1zM55 137h1v2h-1zM-3 139h1v8h-1zM56 139h1v8h-1zM-3 147h60v1h-60zM0 148h1v25h-1zM53 148h1v25h-1zM38 160h7v1h-7zM37 161h1v1h-1zM45 161h1v1h-1zM36 162h1v11h-1zM46 162h1v11h-1zM0 173h34v1h-34zM49 173h5v1h-5z',
    },
    { tone: 'stone', d: 'M9 124h7v1h-7zM1 170h35v1h-35zM47 170h6v1h-6zM34 173h15v2h-15z' },
    { tone: 'brick', d: 'M9 125h5v3h-5z' },
    { tone: 'brickDark', d: 'M14 125h2v3h-2zM9 128h7v1h-7z' },
    {
      tone: 'roof',
      d: 'M3 130h1v1h-1zM41 130h1v1h-1zM2 131h2v2h-2zM5 131h5v2h-5zM11 131h5v2h-5zM17 131h5v2h-5zM23 131h5v2h-5zM29 131h5v2h-5zM35 131h5v2h-5zM41 131h2v2h-2zM1 134h5v1h-5zM7 134h5v1h-5zM13 134h5v1h-5zM19 134h5v1h-5zM25 134h5v1h-5zM31 134h5v1h-5zM37 134h5v1h-5zM43 134h1v1h-1zM0 135h5v2h-5zM6 135h5v2h-5zM12 135h5v2h-5zM18 135h5v2h-5zM24 135h5v2h-5zM30 135h5v2h-5zM36 135h5v2h-5zM42 135h3v2h-3zM-1 138h2v1h-2zM2 138h5v1h-5zM8 138h5v1h-5zM14 138h5v1h-5zM20 138h5v1h-5zM26 138h5v1h-5zM32 138h5v1h-5zM38 138h5v1h-5zM44 138h2v1h-2zM-2 139h2v2h-2zM1 139h5v2h-5zM7 139h5v2h-5zM13 139h5v2h-5zM19 139h5v2h-5zM25 139h5v2h-5zM31 139h5v2h-5zM37 139h5v2h-5zM43 139h4v2h-4zM-2 142h5v3h-5zM4 142h5v3h-5zM10 142h5v3h-5zM16 142h5v3h-5zM22 142h5v3h-5zM28 142h5v3h-5zM34 142h5v3h-5zM40 142h5v3h-5zM46 142h1v3h-1zM-2 146h2v1h-2zM1 146h5v1h-5zM7 146h5v1h-5zM13 146h5v1h-5zM19 146h5v1h-5zM25 146h5v1h-5zM31 146h5v1h-5zM37 146h5v1h-5zM43 146h4v1h-4z',
    },
    { tone: 'ridge', d: 'M4 130h37v1h-37z' },
    {
      tone: 'roofDark',
      d: 'M42 130h9v1h-9zM4 131h1v2h-1zM10 131h1v2h-1zM16 131h1v2h-1zM22 131h1v2h-1zM28 131h1v2h-1zM34 131h1v2h-1zM40 131h1v2h-1zM43 131h9v2h-9zM1 133h52v1h-52zM6 134h1v1h-1zM12 134h1v1h-1zM18 134h1v1h-1zM24 134h1v1h-1zM30 134h1v1h-1zM36 134h1v1h-1zM42 134h1v1h-1zM44 134h9v1h-9zM5 135h1v2h-1zM11 135h1v2h-1zM17 135h1v2h-1zM23 135h1v2h-1zM29 135h1v2h-1zM35 135h1v2h-1zM41 135h1v2h-1zM45 135h9v2h-9zM-1 137h56v1h-56zM1 138h1v1h-1zM7 138h1v1h-1zM13 138h1v1h-1zM19 138h1v1h-1zM25 138h1v1h-1zM31 138h1v1h-1zM37 138h1v1h-1zM43 138h1v1h-1zM46 138h9v1h-9zM0 139h1v2h-1zM6 139h1v2h-1zM12 139h1v2h-1zM18 139h1v2h-1zM24 139h1v2h-1zM30 139h1v2h-1zM36 139h1v2h-1zM42 139h1v2h-1zM47 139h9v2h-9zM-2 141h58v1h-58zM3 142h1v3h-1zM9 142h1v3h-1zM15 142h1v3h-1zM21 142h1v3h-1zM27 142h1v3h-1zM33 142h1v3h-1zM39 142h1v3h-1zM45 142h1v3h-1zM47 142h9v3h-9zM-2 145h58v1h-58zM0 146h1v1h-1zM6 146h1v1h-1zM12 146h1v1h-1zM18 146h1v1h-1zM24 146h1v1h-1zM30 146h1v1h-1zM36 146h1v1h-1zM42 146h1v1h-1zM47 146h9v1h-9z',
    },
    { tone: 'wallShade', d: 'M1 148h52v3h-52zM49 151h4v19h-4z' },
    {
      tone: 'wall',
      d: 'M1 151h48v2h-48zM1 153h5v8h-5zM15 153h5v7h-5zM29 153h20v7h-20zM16 160h4v1h-4zM30 160h8v1h-8zM45 160h4v1h-4zM1 161h4v4h-4zM16 161h3v4h-3zM30 161h7v1h-7zM46 161h3v1h-3zM30 162h6v3h-6zM47 162h2v8h-2zM1 165h35v5h-35z',
    },
    {
      tone: 'woodDark',
      d: 'M6 153h9v1h-9zM20 153h9v1h-9zM6 154h1v6h-1zM14 154h1v6h-1zM20 154h1v6h-1zM28 154h1v6h-1zM7 160h2v1h-2zM10 160h2v1h-2zM13 160h2v1h-2zM21 160h2v1h-2zM24 160h2v1h-2zM27 160h2v1h-2zM5 162h1v2h-1zM15 162h1v2h-1zM19 162h1v2h-1zM29 162h1v2h-1zM41 163h1v10h-1zM5 164h11v1h-11zM19 164h11v1h-11z',
    },
    {
      tone: 'lantern',
      d: 'M8 154h2v1h-2zM11 154h2v1h-2zM22 154h2v1h-2zM25 154h2v1h-2zM11 156h2v1h-2zM25 156h2v1h-2zM8 158h2v2h-2zM11 158h2v1h-2zM22 158h2v2h-2zM25 158h2v1h-2zM38 163h2v1h-2zM43 163h2v1h-2zM38 164h1v1h-1zM44 164h1v1h-1zM38 165h2v1h-2zM43 165h2v1h-2z',
    },
    {
      tone: 'lanternCore',
      d: 'M8 155h2v2h-2zM11 155h2v1h-2zM22 155h2v2h-2zM25 155h2v1h-2zM39 164h1v1h-1zM43 164h1v1h-1z',
    },
    {
      tone: 'wood',
      d: 'M7 154h1v3h-1zM10 154h1v3h-1zM13 154h1v3h-1zM21 154h1v3h-1zM24 154h1v3h-1zM27 154h1v3h-1zM7 157h7v1h-7zM21 157h7v1h-7zM7 158h1v2h-1zM10 158h1v2h-1zM13 158h1v2h-1zM21 158h1v2h-1zM24 158h1v2h-1zM27 158h1v2h-1zM38 161h7v1h-7zM6 162h9v2h-9zM20 162h9v2h-9zM37 162h9v1h-9zM37 163h1v3h-1zM40 163h1v3h-1zM42 163h1v3h-1zM45 163h1v3h-1zM37 166h4v7h-4zM42 166h4v2h-4zM42 168h1v1h-1zM45 168h1v1h-1zM42 169h4v4h-4z',
    },
    { tone: 'lanternGlow', d: 'M11 159h2v1h-2zM25 159h2v1h-2z' },
    { tone: 'flowerRed', d: 'M6 160h1v1h-1zM15 160h1v1h-1zM20 160h1v1h-1zM29 160h1v1h-1z' },
    { tone: 'flowerPink', d: 'M9 160h1v1h-1zM23 160h1v1h-1z' },
    { tone: 'star', d: 'M12 160h1v1h-1zM26 160h1v1h-1z' },
    {
      tone: 'leafDark',
      d: 'M5 161h1v1h-1zM7 161h1v1h-1zM9 161h1v1h-1zM11 161h1v1h-1zM13 161h1v1h-1zM15 161h1v1h-1zM19 161h1v1h-1zM21 161h1v1h-1zM23 161h1v1h-1zM25 161h1v1h-1zM27 161h1v1h-1zM29 161h1v1h-1z',
    },
    {
      tone: 'leaf',
      d: 'M6 161h1v1h-1zM8 161h1v1h-1zM10 161h1v1h-1zM12 161h1v1h-1zM14 161h1v1h-1zM20 161h1v1h-1zM22 161h1v1h-1zM24 161h1v1h-1zM26 161h1v1h-1zM28 161h1v1h-1z',
    },
    { tone: 'gold', d: 'M43 168h1v1h-1z' },
    { tone: 'goldDark', d: 'M44 168h1v1h-1z' },
    { tone: 'stoneShade', d: 'M1 171h35v2h-35zM47 171h6v2h-6zM34 175h15v1h-15z' },
  ],
  mart: [
    {
      tone: 'ink',
      d: 'M2 129h52v1h-52zM2 130h1v1h-1zM53 130h1v1h-1zM1 131h1v2h-1zM54 131h1v2h-1zM0 133h1v2h-1zM55 133h1v2h-1zM-1 135h1v2h-1zM56 135h1v2h-1zM-2 137h1v2h-1zM57 137h1v2h-1zM-3 139h1v8h-1zM58 139h1v8h-1zM0 143h29v1h-29zM0 144h1v3h-1zM28 144h1v3h-1zM-3 147h4v1h-4zM28 147h31v1h-31zM0 148h1v4h-1zM28 148h1v4h-1zM55 148h1v25h-1zM0 152h29v1h-29zM0 153h1v20h-1zM11 160h7v1h-7zM10 161h1v1h-1zM18 161h1v1h-1zM9 162h1v11h-1zM19 162h1v11h-1zM0 173h7v1h-7zM22 173h34v1h-34z',
    },
    {
      tone: 'roof',
      d: 'M3 130h1v1h-1zM43 130h1v1h-1zM2 131h2v2h-2zM5 131h5v2h-5zM11 131h5v2h-5zM17 131h5v2h-5zM23 131h5v2h-5zM29 131h5v2h-5zM35 131h5v2h-5zM41 131h4v2h-4zM1 134h5v1h-5zM7 134h5v1h-5zM13 134h5v1h-5zM19 134h5v1h-5zM25 134h5v1h-5zM31 134h5v1h-5zM37 134h5v1h-5zM43 134h3v1h-3zM0 135h5v2h-5zM6 135h5v2h-5zM12 135h5v2h-5zM18 135h5v2h-5zM24 135h5v2h-5zM30 135h5v2h-5zM36 135h5v2h-5zM42 135h5v2h-5zM-1 138h2v1h-2zM2 138h5v1h-5zM8 138h5v1h-5zM14 138h5v1h-5zM20 138h5v1h-5zM26 138h5v1h-5zM32 138h5v1h-5zM38 138h5v1h-5zM44 138h4v1h-4zM-2 139h2v2h-2zM1 139h5v2h-5zM7 139h5v2h-5zM13 139h5v2h-5zM19 139h5v2h-5zM25 139h5v2h-5zM31 139h5v2h-5zM37 139h5v2h-5zM43 139h5v2h-5zM-2 142h5v1h-5zM4 142h5v1h-5zM10 142h5v1h-5zM16 142h5v1h-5zM22 142h5v1h-5zM28 142h5v1h-5zM34 142h5v3h-5zM40 142h5v3h-5zM46 142h3v3h-3zM-2 143h2v2h-2zM29 143h4v2h-4zM-2 146h2v1h-2zM29 146h1v1h-1zM31 146h5v1h-5zM37 146h5v1h-5zM43 146h5v1h-5z',
    },
    { tone: 'ridge', d: 'M4 130h39v1h-39z' },
    {
      tone: 'roofDark',
      d: 'M44 130h9v1h-9zM4 131h1v2h-1zM10 131h1v2h-1zM16 131h1v2h-1zM22 131h1v2h-1zM28 131h1v2h-1zM34 131h1v2h-1zM40 131h1v2h-1zM45 131h9v2h-9zM1 133h54v1h-54zM6 134h1v1h-1zM12 134h1v1h-1zM18 134h1v1h-1zM24 134h1v1h-1zM30 134h1v1h-1zM36 134h1v1h-1zM42 134h1v1h-1zM46 134h9v1h-9zM5 135h1v2h-1zM11 135h1v2h-1zM17 135h1v2h-1zM23 135h1v2h-1zM29 135h1v2h-1zM35 135h1v2h-1zM41 135h1v2h-1zM47 135h9v2h-9zM-1 137h58v1h-58zM1 138h1v1h-1zM7 138h1v1h-1zM13 138h1v1h-1zM19 138h1v1h-1zM25 138h1v1h-1zM31 138h1v1h-1zM37 138h1v1h-1zM43 138h1v1h-1zM48 138h9v1h-9zM0 139h1v2h-1zM6 139h1v2h-1zM12 139h1v2h-1zM18 139h1v2h-1zM24 139h1v2h-1zM30 139h1v2h-1zM36 139h1v2h-1zM42 139h1v2h-1zM48 139h10v2h-10zM-2 141h60v1h-60zM3 142h1v1h-1zM9 142h1v1h-1zM15 142h1v1h-1zM21 142h1v1h-1zM27 142h1v1h-1zM33 142h1v3h-1zM39 142h1v3h-1zM45 142h1v3h-1zM49 142h9v3h-9zM-2 145h2v1h-2zM29 145h29v1h-29zM30 146h1v1h-1zM36 146h1v1h-1zM42 146h1v1h-1zM48 146h10v1h-10z',
    },
    {
      tone: 'cloud',
      d: 'M1 144h27v1h-27zM1 145h2v5h-2zM4 145h3v1h-3zM8 145h2v1h-2zM12 145h2v1h-2zM17 145h2v1h-2zM24 145h4v1h-4zM5 146h1v1h-1zM8 146h1v4h-1zM10 146h2v1h-2zM13 146h1v4h-1zM15 146h2v1h-2zM18 146h3v1h-3zM22 146h6v4h-6zM4 147h1v1h-1zM6 147h1v1h-1zM17 147h4v2h-4zM4 148h3v2h-3zM10 148h2v2h-2zM15 148h1v1h-1zM15 149h2v1h-2zM18 149h3v1h-3z',
    },
    {
      tone: 'roofBlueDark',
      d: 'M3 145h1v1h-1zM7 145h1v1h-1zM10 145h2v1h-2zM14 145h3v1h-3zM19 145h5v1h-5zM3 146h2v1h-2zM6 146h2v1h-2zM9 146h1v1h-1zM12 146h1v1h-1zM14 146h1v1h-1zM17 146h1v1h-1zM21 146h1v4h-1zM3 147h1v3h-1zM5 147h1v1h-1zM7 147h1v3h-1zM9 147h4v1h-4zM14 147h3v1h-3zM9 148h1v2h-1zM12 148h1v2h-1zM14 148h1v2h-1zM16 148h1v1h-1zM17 149h1v1h-1z',
    },
    { tone: 'wallShade', d: 'M29 148h26v3h-26zM51 151h4v19h-4z' },
    { tone: 'cloudShade', d: 'M1 150h27v2h-27z' },
    {
      tone: 'wall',
      d: 'M29 151h22v2h-22zM1 153h25v7h-25zM35 153h5v7h-5zM49 153h2v7h-2zM1 160h10v1h-10zM18 160h8v1h-8zM36 160h4v1h-4zM50 160h1v5h-1zM1 161h9v1h-9zM19 161h6v1h-6zM36 161h3v4h-3zM1 162h8v8h-8zM20 162h5v3h-5zM20 165h31v5h-31z',
    },
    {
      tone: 'woodDark',
      d: 'M26 153h9v1h-9zM40 153h9v1h-9zM26 154h1v6h-1zM34 154h1v6h-1zM40 154h1v6h-1zM48 154h1v6h-1zM27 160h2v1h-2zM30 160h2v1h-2zM33 160h2v1h-2zM41 160h2v1h-2zM44 160h2v1h-2zM47 160h2v1h-2zM25 162h1v2h-1zM35 162h1v2h-1zM39 162h1v2h-1zM49 162h1v2h-1zM14 163h1v10h-1zM25 164h11v1h-11zM39 164h11v1h-11z',
    },
    {
      tone: 'lantern',
      d: 'M28 154h2v1h-2zM31 154h2v1h-2zM42 154h2v1h-2zM45 154h2v1h-2zM31 156h2v1h-2zM45 156h2v1h-2zM28 158h2v2h-2zM31 158h2v1h-2zM42 158h2v2h-2zM45 158h2v1h-2zM11 163h2v1h-2zM16 163h2v1h-2zM11 164h1v1h-1zM17 164h1v1h-1zM11 165h2v1h-2zM16 165h2v1h-2z',
    },
    {
      tone: 'lanternCore',
      d: 'M28 155h2v2h-2zM31 155h2v1h-2zM42 155h2v2h-2zM45 155h2v1h-2zM12 164h1v1h-1zM16 164h1v1h-1z',
    },
    {
      tone: 'wood',
      d: 'M27 154h1v3h-1zM30 154h1v3h-1zM33 154h1v3h-1zM41 154h1v3h-1zM44 154h1v3h-1zM47 154h1v3h-1zM27 157h7v1h-7zM41 157h7v1h-7zM27 158h1v2h-1zM30 158h1v2h-1zM33 158h1v2h-1zM41 158h1v2h-1zM44 158h1v2h-1zM47 158h1v2h-1zM11 161h7v1h-7zM10 162h9v1h-9zM26 162h9v2h-9zM40 162h9v2h-9zM10 163h1v3h-1zM13 163h1v3h-1zM15 163h1v3h-1zM18 163h1v3h-1zM10 166h4v7h-4zM15 166h4v2h-4zM15 168h1v1h-1zM18 168h1v1h-1zM15 169h4v4h-4z',
    },
    { tone: 'lanternGlow', d: 'M31 159h2v1h-2zM45 159h2v1h-2z' },
    { tone: 'flowerRed', d: 'M26 160h1v1h-1zM35 160h1v1h-1zM40 160h1v1h-1zM49 160h1v1h-1z' },
    { tone: 'flowerPink', d: 'M29 160h1v1h-1zM43 160h1v1h-1z' },
    { tone: 'star', d: 'M32 160h1v1h-1zM46 160h1v1h-1z' },
    {
      tone: 'leafDark',
      d: 'M25 161h1v1h-1zM27 161h1v1h-1zM29 161h1v1h-1zM31 161h1v1h-1zM33 161h1v1h-1zM35 161h1v1h-1zM39 161h1v1h-1zM41 161h1v1h-1zM43 161h1v1h-1zM45 161h1v1h-1zM47 161h1v1h-1zM49 161h1v1h-1z',
    },
    {
      tone: 'leaf',
      d: 'M26 161h1v1h-1zM28 161h1v1h-1zM30 161h1v1h-1zM32 161h1v1h-1zM34 161h1v1h-1zM40 161h1v1h-1zM42 161h1v1h-1zM44 161h1v1h-1zM46 161h1v1h-1zM48 161h1v1h-1z',
    },
    { tone: 'gold', d: 'M16 168h1v1h-1z' },
    { tone: 'goldDark', d: 'M17 168h1v1h-1z' },
    { tone: 'stone', d: 'M1 170h8v1h-8zM20 170h35v1h-35zM7 173h15v2h-15z' },
    { tone: 'stoneShade', d: 'M1 171h8v2h-8zM20 171h35v2h-35zM7 175h15v1h-15z' },
  ],
} as const satisfies Record<string, readonly HousePath[]>;

export const ROOFS = {
  red: { roof: 'roofRed', roofDark: 'roofRedDark', ridge: 'flowerPink' },
  blue: { roof: 'roofBlue', roofDark: 'roofBlueDark', ridge: 'daySky' },
  green: { roof: 'roofGreen', roofDark: 'roofGreenDark', ridge: 'leaf' },
} as const satisfies Record<string, Readonly<Record<RoofTone, WorldColor>>>;

export const HOUSES: readonly HousePlace[] = [
  { x: -24, shape: 'cottage', roof: 'red' },
  { x: 30, shape: 'villa', roof: 'green' },
  { x: 92, shape: 'cottage', roof: 'blue' },
  { x: 150, shape: 'villa', roof: 'red' },
  { x: 336, shape: 'mart', roof: 'blue' },
  { x: 400, shape: 'cottage', roof: 'red' },
  { x: 458, shape: 'villa', roof: 'green' },
  { x: 518, shape: 'cottage', roof: 'blue' },
];

export const PROPS: readonly ScenePath[] = [
  {
    tone: 'ink',
    d: 'M24 143h2v1h-2zM144 143h2v1h-2zM395 143h2v1h-2zM514 143h2v1h-2zM23 144h1v1h-1zM26 144h1v1h-1zM143 144h1v1h-1zM146 144h1v1h-1zM394 144h1v1h-1zM397 144h1v1h-1zM513 144h1v1h-1zM516 144h1v1h-1zM22 145h6v1h-6zM142 145h6v1h-6zM234 145h2v1h-2zM306 145h2v1h-2zM393 145h6v1h-6zM512 145h6v1h-6zM21 146h1v1h-1zM28 146h1v1h-1zM141 146h1v1h-1zM148 146h1v1h-1zM233 146h1v1h-1zM236 146h1v1h-1zM305 146h1v1h-1zM308 146h1v1h-1zM392 146h1v1h-1zM399 146h1v1h-1zM511 146h1v1h-1zM518 146h1v1h-1zM20 147h10v1h-10zM140 147h10v1h-10zM232 147h6v1h-6zM304 147h6v1h-6zM391 147h10v1h-10zM510 147h10v1h-10zM21 148h1v4h-1zM28 148h1v4h-1zM141 148h1v4h-1zM148 148h1v4h-1zM231 148h1v1h-1zM238 148h1v1h-1zM303 148h1v1h-1zM310 148h1v1h-1zM392 148h1v4h-1zM399 148h1v4h-1zM511 148h1v4h-1zM518 148h1v4h-1zM230 149h10v1h-10zM302 149h10v1h-10zM231 150h1v4h-1zM238 150h1v4h-1zM303 150h1v4h-1zM310 150h1v4h-1zM21 152h8v1h-8zM141 152h8v1h-8zM392 152h8v1h-8zM511 152h8v1h-8zM22 153h1v1h-1zM27 153h1v1h-1zM142 153h1v1h-1zM147 153h1v1h-1zM393 153h1v1h-1zM398 153h1v1h-1zM512 153h1v1h-1zM517 153h1v1h-1zM23 154h1v7h-1zM26 154h1v7h-1zM143 154h1v7h-1zM146 154h1v7h-1zM231 154h8v1h-8zM303 154h8v1h-8zM394 154h1v7h-1zM397 154h1v7h-1zM513 154h1v7h-1zM516 154h1v7h-1zM232 155h1v1h-1zM237 155h1v1h-1zM304 155h1v1h-1zM309 155h1v1h-1zM233 156h1v7h-1zM236 156h1v7h-1zM305 156h1v7h-1zM308 156h1v7h-1zM22 161h6v2h-6zM142 161h6v2h-6zM393 161h6v2h-6zM512 161h6v2h-6zM23 163h1v15h-1zM26 163h1v15h-1zM143 163h1v15h-1zM146 163h1v15h-1zM206 163h2v1h-2zM209 163h2v1h-2zM215 163h2v1h-2zM218 163h2v1h-2zM224 163h2v1h-2zM227 163h2v1h-2zM232 163h6v2h-6zM304 163h6v2h-6zM314 163h2v1h-2zM317 163h2v1h-2zM323 163h2v1h-2zM326 163h2v1h-2zM332 163h2v1h-2zM335 163h2v1h-2zM394 163h1v15h-1zM397 163h1v15h-1zM513 163h1v15h-1zM516 163h1v15h-1zM206 164h1v11h-1zM210 164h1v4h-1zM215 164h1v4h-1zM219 164h1v4h-1zM224 164h1v4h-1zM228 164h1v4h-1zM314 164h1v4h-1zM318 164h1v4h-1zM323 164h1v4h-1zM327 164h1v4h-1zM332 164h1v4h-1zM336 164h1v11h-1zM233 165h1v3h-1zM236 165h2v11h-2zM305 165h1v15h-1zM308 165h2v3h-2zM210 168h6v1h-6zM219 168h6v1h-6zM228 168h6v1h-6zM308 168h7v1h-7zM318 168h6v1h-6zM327 168h6v1h-6zM210 169h1v3h-1zM215 169h1v3h-1zM219 169h1v3h-1zM224 169h1v3h-1zM228 169h1v3h-1zM233 169h1v3h-1zM308 169h2v3h-2zM314 169h1v3h-1zM318 169h1v3h-1zM323 169h1v3h-1zM327 169h1v3h-1zM332 169h1v3h-1zM210 172h6v1h-6zM219 172h6v1h-6zM228 172h6v1h-6zM308 172h7v1h-7zM318 172h6v1h-6zM327 172h6v1h-6zM210 173h1v2h-1zM215 173h1v2h-1zM219 173h1v2h-1zM224 173h1v2h-1zM228 173h1v2h-1zM233 173h1v7h-1zM308 173h2v3h-2zM314 173h1v2h-1zM318 173h1v2h-1zM323 173h1v2h-1zM327 173h1v2h-1zM332 173h1v2h-1zM206 175h5v1h-5zM215 175h5v1h-5zM224 175h5v1h-5zM314 175h5v1h-5zM323 175h5v1h-5zM332 175h5v1h-5zM236 176h1v4h-1zM308 176h1v4h-1zM21 178h8v1h-8zM141 178h8v1h-8zM392 178h8v1h-8zM511 178h8v1h-8zM21 179h1v2h-1zM28 179h1v2h-1zM103 179h8v1h-8zM113 179h8v1h-8zM141 179h1v2h-1zM148 179h1v2h-1zM203 179h12v1h-12zM392 179h1v2h-1zM399 179h1v2h-1zM511 179h1v2h-1zM518 179h1v2h-1zM101 180h2v1h-2zM121 180h2v1h-2zM203 180h1v6h-1zM214 180h1v6h-1zM231 180h8v1h-8zM303 180h8v1h-8zM21 181h8v1h-8zM102 181h2v1h-2zM120 181h2v1h-2zM141 181h8v1h-8zM231 181h1v2h-1zM238 181h1v2h-1zM303 181h1v2h-1zM310 181h1v2h-1zM392 181h8v1h-8zM511 181h8v1h-8zM106 182h12v1h-12zM109 183h1v10h-1zM114 183h1v10h-1zM231 183h8v1h-8zM303 183h8v1h-8zM170 184h1v5h-1zM189 184h1v5h-1zM352 184h1v5h-1zM371 184h1v5h-1zM410 184h30v1h-30zM313 185h1v5h-1zM332 185h1v5h-1zM410 185h1v2h-1zM439 185h1v2h-1zM203 186h12v1h-12zM207 187h1v4h-1zM210 187h1v4h-1zM410 187h30v1h-30zM412 188h1v2h-1zM414 188h1v2h-1zM435 188h1v2h-1zM437 188h1v2h-1zM170 189h20v1h-20zM352 189h20v1h-20zM313 190h20v1h-20zM410 190h3v1h-3zM414 190h22v1h-22zM437 190h3v1h-3zM206 191h6v1h-6zM410 191h1v2h-1zM412 191h1v2h-1zM414 191h1v2h-1zM435 191h1v2h-1zM437 191h1v2h-1zM439 191h1v2h-1zM95 193h6v1h-6zM102 193h8v1h-8zM114 193h8v1h-8zM123 193h6v1h-6zM410 193h3v1h-3zM414 193h22v1h-22zM437 193h3v1h-3zM92 194h4v1h-4zM109 194h1v1h-1zM114 194h1v1h-1zM128 194h4v1h-4zM412 194h1v2h-1zM414 194h1v2h-1zM435 194h1v2h-1zM437 194h1v2h-1zM91 195h2v1h-2zM131 195h2v1h-2zM90 196h2v1h-2zM132 196h2v1h-2zM412 196h3v1h-3zM435 196h3v1h-3zM90 197h1v2h-1zM133 197h1v2h-1zM91 199h1v1h-1zM132 199h1v1h-1zM92 200h1v1h-1zM131 200h1v1h-1zM95 201h34v1h-34z',
  },
  {
    tone: 'gold',
    d: 'M24 144h2v1h-2zM144 144h2v1h-2zM395 144h2v1h-2zM514 144h2v1h-2zM234 146h2v1h-2zM306 146h2v1h-2zM174 182h1v1h-1zM183 182h1v1h-1zM356 182h1v1h-1zM365 182h1v1h-1zM317 183h1v1h-1zM326 183h1v1h-1z',
  },
  {
    tone: 'ironLight',
    d: 'M22 146h6v1h-6zM142 146h6v1h-6zM393 146h6v1h-6zM512 146h6v1h-6zM232 148h6v1h-6zM304 148h6v1h-6zM23 153h4v1h-4zM143 153h4v1h-4zM394 153h4v1h-4zM513 153h4v1h-4zM24 154h2v1h-2zM144 154h2v1h-2zM395 154h2v1h-2zM514 154h2v1h-2zM24 155h1v6h-1zM144 155h1v6h-1zM233 155h4v1h-4zM305 155h4v1h-4zM395 155h1v6h-1zM514 155h1v6h-1zM234 156h2v1h-2zM306 156h2v1h-2zM234 157h1v6h-1zM306 157h1v6h-1zM24 163h1v15h-1zM144 163h1v15h-1zM395 163h1v15h-1zM514 163h1v15h-1zM234 165h1v15h-1zM306 165h1v15h-1zM22 179h2v2h-2zM142 179h2v2h-2zM393 179h2v2h-2zM512 179h2v2h-2zM232 181h2v2h-2zM304 181h2v2h-2zM413 188h1v8h-1zM436 188h1v8h-1z',
  },
  {
    tone: 'lantern',
    d: 'M22 148h2v1h-2zM26 148h2v1h-2zM142 148h2v1h-2zM146 148h2v1h-2zM393 148h2v1h-2zM397 148h2v1h-2zM512 148h2v1h-2zM516 148h2v1h-2zM22 149h1v2h-1zM142 149h1v2h-1zM393 149h1v2h-1zM512 149h1v2h-1zM232 150h2v1h-2zM236 150h2v1h-2zM304 150h2v1h-2zM308 150h2v1h-2zM22 151h2v1h-2zM142 151h2v1h-2zM232 151h1v2h-1zM304 151h1v2h-1zM393 151h2v1h-2zM512 151h2v1h-2zM232 153h2v1h-2zM304 153h2v1h-2z',
  },
  {
    tone: 'lanternCore',
    d: 'M24 148h2v1h-2zM144 148h2v1h-2zM395 148h2v1h-2zM514 148h2v1h-2zM23 149h4v2h-4zM143 149h4v2h-4zM394 149h4v2h-4zM513 149h4v2h-4zM234 150h2v1h-2zM306 150h2v1h-2zM24 151h2v1h-2zM144 151h2v1h-2zM233 151h4v2h-4zM305 151h4v2h-4zM395 151h2v1h-2zM514 151h2v1h-2zM234 153h2v1h-2zM306 153h2v1h-2z',
  },
  {
    tone: 'lanternGlow',
    d: 'M27 149h1v2h-1zM147 149h1v2h-1zM398 149h1v2h-1zM517 149h1v2h-1zM26 151h2v1h-2zM146 151h2v1h-2zM237 151h1v2h-1zM309 151h1v2h-1zM397 151h2v1h-2zM516 151h2v1h-2zM236 153h2v1h-2zM308 153h2v1h-2z',
  },
  {
    tone: 'iron',
    d: 'M25 155h1v6h-1zM145 155h1v6h-1zM396 155h1v6h-1zM515 155h1v6h-1zM235 157h1v6h-1zM307 157h1v6h-1zM25 163h1v15h-1zM145 163h1v15h-1zM396 163h1v15h-1zM515 163h1v15h-1zM235 165h1v15h-1zM307 165h1v15h-1zM24 179h4v2h-4zM144 179h4v2h-4zM395 179h4v2h-4zM514 179h4v2h-4zM234 181h4v2h-4zM306 181h4v2h-4z',
  },
  {
    tone: 'wood',
    d: 'M208 163h1v1h-1zM217 163h1v1h-1zM226 163h1v1h-1zM316 163h1v1h-1zM325 163h1v1h-1zM334 163h1v1h-1zM208 164h2v11h-2zM217 164h2v11h-2zM226 164h2v11h-2zM316 164h2v11h-2zM325 164h2v11h-2zM334 164h2v11h-2zM211 167h4v1h-4zM220 167h4v1h-4zM229 167h4v1h-4zM310 167h4v1h-4zM319 167h4v1h-4zM328 167h4v1h-4zM211 171h4v1h-4zM220 171h4v1h-4zM229 171h4v1h-4zM310 171h4v1h-4zM319 171h4v1h-4zM328 171h4v1h-4zM204 181h1v2h-1zM207 181h1v1h-1zM210 181h4v1h-4zM210 182h1v1h-1zM213 182h1v1h-1zM204 183h2v1h-2zM209 183h5v1h-5zM204 184h3v1h-3zM208 184h3v1h-3zM213 184h1v1h-1zM411 186h28v1h-28zM208 187h1v4h-1zM411 192h1v1h-1zM415 192h20v1h-20zM438 192h1v1h-1z',
  },
  {
    tone: 'brickLight',
    d: 'M207 164h1v11h-1zM216 164h1v11h-1zM225 164h1v11h-1zM315 164h1v11h-1zM324 164h1v11h-1zM333 164h1v11h-1zM211 166h4v1h-4zM220 166h4v1h-4zM229 166h4v1h-4zM310 166h4v1h-4zM319 166h4v1h-4zM328 166h4v1h-4zM211 170h4v1h-4zM220 170h4v1h-4zM229 170h4v1h-4zM310 170h4v1h-4zM319 170h4v1h-4zM328 170h4v1h-4zM204 180h10v1h-10zM411 185h28v1h-28zM411 191h1v1h-1zM415 191h20v1h-20zM438 191h1v1h-1z',
  },
  {
    tone: 'dayHorizon',
    d: 'M111 174h2v6h-2zM108 180h8v1h-8zM102 182h1v3h-1zM121 182h1v3h-1zM101 185h2v3h-2zM121 185h2v3h-2zM101 188h1v6h-1zM122 188h1v6h-1zM103 195h18v1h-18z',
  },
  {
    tone: 'daySky',
    d: 'M103 180h5v1h-5zM116 180h5v1h-5zM98 194h11v1h-11zM115 194h11v1h-11zM96 195h7v1h-7zM121 195h7v1h-7z',
  },
  {
    tone: 'stone',
    d: 'M104 181h16v1h-16zM110 183h2v12h-2zM171 185h18v2h-18zM353 185h18v2h-18zM257 186h13v1h-13zM271 186h12v1h-12zM314 186h18v2h-18zM244 187h8v1h-8zM253 187h35v1h-35zM289 187h7v1h-7zM236 188h16v1h-16zM288 188h16v1h-16zM231 189h3v1h-3zM235 189h8v1h-8zM252 189h36v1h-36zM297 189h9v1h-9zM307 189h2v1h-2zM226 190h11v1h-11zM243 190h54v1h-54zM303 190h3v1h-3zM307 190h6v1h-6zM222 191h10v1h-10zM237 191h66v1h-66zM308 191h10v1h-10zM219 192h9v1h-9zM232 192h76v1h-76zM312 192h9v1h-9zM217 193h1v1h-1zM219 193h6v1h-6zM228 193h84v1h-84zM315 193h7v1h-7zM96 194h2v1h-2zM126 194h2v1h-2zM215 194h3v1h-3zM219 194h4v1h-4zM225 194h90v1h-90zM317 194h5v1h-5zM323 194h2v1h-2zM93 195h3v1h-3zM128 195h3v1h-3zM214 195h4v1h-4zM219 195h2v1h-2zM223 195h94v1h-94zM319 195h3v1h-3zM323 195h3v1h-3zM92 196h40v1h-40zM212 196h8v1h-8zM221 196h98v1h-98zM320 196h2v1h-2zM323 196h5v2h-5zM91 197h42v1h-42zM212 197h7v1h-7zM220 197h100v1h-100zM321 197h1v1h-1zM211 198h8v2h-8zM220 198h27v1h-27zM298 198h22v1h-22zM321 198h8v2h-8zM220 199h24v1h-24zM301 199h19v1h-19zM212 200h7v1h-7zM220 200h26v1h-26zM299 200h21v1h-21zM321 200h1v1h-1zM323 200h5v2h-5zM212 201h8v1h-8zM221 201h31v1h-31zM292 201h27v1h-27zM320 201h2v1h-2zM214 202h4v1h-4zM219 202h2v1h-2zM223 202h94v1h-94zM319 202h3v1h-3zM323 202h3v1h-3zM215 203h3v1h-3zM219 203h4v1h-4zM225 203h90v1h-90zM317 203h5v1h-5zM323 203h2v1h-2zM217 204h1v1h-1zM219 204h6v1h-6zM228 204h84v1h-84zM315 204h7v1h-7zM219 205h9v1h-9zM232 205h76v1h-76zM312 205h9v1h-9zM222 206h10v1h-10zM237 206h66v1h-66zM308 206h10v1h-10zM226 207h11v1h-11zM243 207h54v1h-54zM303 207h3v1h-3zM307 207h7v1h-7zM231 208h3v1h-3zM235 208h8v1h-8zM252 208h36v1h-36zM297 208h9v1h-9zM307 208h2v1h-2zM236 209h16v1h-16zM288 209h16v1h-16zM244 210h8v1h-8zM253 210h35v1h-35zM289 210h7v1h-7zM257 211h13v1h-13zM271 211h12v1h-12z',
  },
  {
    tone: 'flowerRed',
    d: 'M171 181h2v1h-2zM180 181h2v1h-2zM205 181h2v1h-2zM208 181h2v1h-2zM353 181h2v1h-2zM362 181h2v1h-2zM172 182h1v1h-1zM177 182h1v1h-1zM181 182h1v1h-1zM186 182h1v1h-1zM205 182h5v1h-5zM314 182h2v1h-2zM323 182h2v1h-2zM354 182h1v1h-1zM359 182h1v1h-1zM363 182h1v1h-1zM368 182h1v1h-1zM206 183h3v1h-3zM315 183h1v1h-1zM320 183h1v1h-1zM324 183h1v1h-1zM329 183h1v1h-1zM207 184h1v1h-1z',
  },
  {
    tone: 'star',
    d: 'M174 181h2v1h-2zM183 181h2v1h-2zM356 181h2v1h-2zM365 181h2v1h-2zM175 182h1v1h-1zM184 182h1v1h-1zM317 182h2v1h-2zM326 182h2v1h-2zM357 182h1v1h-1zM366 182h1v1h-1zM318 183h1v1h-1zM327 183h1v1h-1z',
  },
  {
    tone: 'flowerPink',
    d: 'M177 181h2v1h-2zM186 181h2v1h-2zM359 181h2v1h-2zM368 181h2v1h-2zM178 182h1v1h-1zM187 182h1v1h-1zM320 182h2v1h-2zM329 182h2v1h-2zM360 182h1v1h-1zM369 182h1v1h-1zM321 183h1v1h-1zM330 183h1v1h-1z',
  },
  {
    tone: 'roofRedDark',
    d: 'M171 182h1v1h-1zM180 182h1v1h-1zM353 182h1v1h-1zM362 182h1v1h-1zM314 183h1v1h-1zM323 183h1v1h-1z',
  },
  { tone: 'wall', d: 'M211 182h2v1h-2zM211 184h2v1h-2z' },
  {
    tone: 'leaf',
    d: 'M171 183h2v1h-2zM174 183h2v1h-2zM177 183h2v1h-2zM180 183h2v1h-2zM183 183h2v1h-2zM186 183h2v1h-2zM353 183h2v1h-2zM356 183h2v1h-2zM359 183h2v1h-2zM362 183h2v1h-2zM365 183h2v1h-2zM368 183h2v1h-2zM314 184h2v1h-2zM317 184h2v1h-2zM320 184h2v1h-2zM323 184h2v1h-2zM326 184h2v1h-2zM329 184h2v1h-2z',
  },
  {
    tone: 'leafDark',
    d: 'M173 183h1v1h-1zM176 183h1v1h-1zM179 183h1v1h-1zM182 183h1v1h-1zM185 183h1v1h-1zM188 183h1v1h-1zM355 183h1v1h-1zM358 183h1v1h-1zM361 183h1v1h-1zM364 183h1v1h-1zM367 183h1v1h-1zM370 183h1v1h-1zM171 184h18v1h-18zM316 184h1v1h-1zM319 184h1v1h-1zM322 184h1v1h-1zM325 184h1v1h-1zM328 184h1v1h-1zM331 184h1v1h-1zM353 184h18v1h-18zM314 185h18v1h-18z',
  },
  { tone: 'woodDark', d: 'M204 185h10v1h-10zM209 187h1v4h-1z' },
  {
    tone: 'brickDark',
    d: 'M253 185h16v1h-16zM271 185h16v1h-16zM241 186h6v1h-6zM293 186h6v1h-6zM234 187h4v1h-4zM302 187h4v1h-4zM228 188h3v1h-3zM309 188h3v1h-3zM223 189h3v1h-3zM219 190h3v1h-3zM216 191h3v1h-3zM321 191h3v1h-3zM213 192h3v1h-3zM324 192h3v1h-3zM211 193h3v1h-3zM326 193h3v1h-3zM209 194h3v1h-3zM328 194h3v1h-3zM208 195h2v1h-2zM330 195h2v1h-2zM207 196h2v1h-2zM331 196h2v1h-2zM206 197h3v1h-3zM331 197h3v1h-3zM206 198h2v2h-2zM332 198h2v2h-2zM206 200h3v1h-3zM331 200h3v1h-3zM207 201h2v1h-2zM331 201h2v1h-2zM208 202h2v1h-2zM330 202h2v1h-2zM209 203h3v1h-3zM328 203h3v1h-3zM211 204h3v1h-3zM326 204h3v1h-3zM213 205h3v1h-3zM324 205h3v1h-3zM216 206h3v1h-3zM321 206h3v1h-3zM219 207h3v1h-3zM318 207h3v1h-3zM223 208h3v1h-3zM314 208h3v1h-3zM228 209h3v1h-3zM309 209h3v1h-3zM234 210h4v1h-4zM302 210h4v1h-4zM241 211h6v1h-6zM293 211h6v1h-6zM253 212h16v1h-16zM271 212h16v1h-16z',
  },
  {
    tone: 'stoneShade',
    d: 'M112 183h2v12h-2zM269 185h2v1h-2zM247 186h10v1h-10zM270 186h1v1h-1zM283 186h10v1h-10zM171 187h18v2h-18zM238 187h6v1h-6zM252 187h1v1h-1zM288 187h1v1h-1zM296 187h6v1h-6zM353 187h18v2h-18zM231 188h5v1h-5zM252 188h36v1h-36zM304 188h5v1h-5zM314 188h18v2h-18zM226 189h5v1h-5zM234 189h1v1h-1zM243 189h9v1h-9zM288 189h9v1h-9zM306 189h1v2h-1zM309 189h4v1h-4zM222 190h4v1h-4zM237 190h6v1h-6zM297 190h6v1h-6zM219 191h3v1h-3zM232 191h5v1h-5zM303 191h5v1h-5zM318 191h3v1h-3zM216 192h3v1h-3zM228 192h4v1h-4zM308 192h4v1h-4zM321 192h3v1h-3zM214 193h3v1h-3zM218 193h1v3h-1zM225 193h3v1h-3zM312 193h3v1h-3zM322 193h4v1h-4zM212 194h3v1h-3zM223 194h2v1h-2zM315 194h2v1h-2zM322 194h1v4h-1zM325 194h3v1h-3zM210 195h4v1h-4zM221 195h2v1h-2zM317 195h2v1h-2zM326 195h4v1h-4zM209 196h3v2h-3zM220 196h1v1h-1zM319 196h1v1h-1zM328 196h3v2h-3zM219 197h1v4h-1zM320 197h1v4h-1zM91 198h42v1h-42zM208 198h3v2h-3zM247 198h51v1h-51zM329 198h3v2h-3zM92 199h40v1h-40zM244 199h57v1h-57zM93 200h38v1h-38zM209 200h3v2h-3zM246 200h53v1h-53zM322 200h1v4h-1zM328 200h3v2h-3zM220 201h1v1h-1zM252 201h40v1h-40zM319 201h1v1h-1zM210 202h4v1h-4zM218 202h1v3h-1zM221 202h2v1h-2zM317 202h2v1h-2zM326 202h4v1h-4zM212 203h3v1h-3zM223 203h2v1h-2zM315 203h2v1h-2zM325 203h3v1h-3zM214 204h3v1h-3zM225 204h3v1h-3zM312 204h3v1h-3zM322 204h4v1h-4zM216 205h3v1h-3zM228 205h4v1h-4zM308 205h4v1h-4zM321 205h3v1h-3zM219 206h3v1h-3zM232 206h5v1h-5zM303 206h5v1h-5zM318 206h3v1h-3zM222 207h4v1h-4zM237 207h6v1h-6zM297 207h6v1h-6zM306 207h1v2h-1zM314 207h4v1h-4zM226 208h5v1h-5zM234 208h1v1h-1zM243 208h9v1h-9zM288 208h9v1h-9zM309 208h5v1h-5zM231 209h5v1h-5zM252 209h36v1h-36zM304 209h5v1h-5zM238 210h6v1h-6zM252 210h1v1h-1zM288 210h1v1h-1zM296 210h6v1h-6zM247 211h10v1h-10zM270 211h1v1h-1zM283 211h10v1h-10zM269 212h2v1h-2z',
  },
];

/** Centro da luz de cada poste. */
export const LAMPS = [
  { x: 235, y: 152 },
  { x: 307, y: 152 },
  { x: 145, y: 150 },
  { x: 396, y: 150 },
  { x: 25, y: 150 },
  { x: 515, y: 150 },
] as const;
