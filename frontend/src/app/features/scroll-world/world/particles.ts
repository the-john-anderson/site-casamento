import { WORLD } from '../../../shared/art/world-palette';

/** Um pixel (ou quase) solto no ar. */
export interface Particle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: string;
}

const CONFETTI_COLORS = [
  WORLD.flowerRed,
  WORLD.gold,
  '#7fd4ff',
  WORLD.flowerPink,
  '#8fe388',
  WORLD.cloud,
] as const;

/** Sorteio fixo por índice: a partícula é função do tempo, sem estado a guardar entre quadros. */
export function luck(index: number, salt: number): number {
  const wave = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return wave - Math.floor(wave);
}

function pick<T>(list: readonly T[], ratio: number): T {
  const item = list[Math.floor(ratio * list.length)] ?? list[0];
  if (item === undefined) {
    throw new Error('Lista vazia.');
  }
  return item;
}

/** Papel picado caindo sobre a festa, em uma área de `width` por `height`. */
export function confetti(
  seconds: number,
  count: number,
  width: number,
  height: number,
): Particle[] {
  return Array.from({ length: count }, (_, index) => {
    const speed = 16 + luck(index, 1) * 20;
    const fall = (luck(index, 2) * height + seconds * speed) % height;
    const sway = Math.sin(seconds * (1.2 + luck(index, 3)) + index) * 6;
    const isFlat = Math.floor(seconds * 5 + luck(index, 4) * 4) % 2 === 0;
    return {
      x: Math.round(luck(index, 5) * width + sway),
      y: Math.round(fall),
      width: isFlat ? 3 : 2,
      height: isFlat ? 1 : 2,
      color: pick(CONFETTI_COLORS, luck(index, 6)),
    };
  });
}

const GOLD_DUST = [WORLD.gold, '#fff1a6', WORLD.lantern, WORLD.cloud] as const;

/** Poeira dourada que sobe em volta dos noivos no pedido. O centro é (0, 0), na linha dos pés. */
export function goldDust(seconds: number, count: number): Particle[] {
  return Array.from({ length: count }, (_, index) => {
    const period = 2.2 + luck(index, 1) * 2;
    const life = (seconds / period + luck(index, 2)) % 1;
    const size = life < 0.75 && luck(index, 3) > 0.45 ? 2 : 1;
    const sway = Math.sin(life * 6 + index) * 4;
    return {
      x: Math.round((luck(index, 4) - 0.5) * 92 + sway),
      y: Math.round(-6 - life * 74),
      width: size,
      height: size,
      color: pick(GOLD_DUST, luck(index, 5)),
    };
  });
}

const BURST_COLORS = [
  ['#ffffff', WORLD.gold, WORLD.lanternGlow],
  ['#ffffff', WORLD.flowerPink, WORLD.flowerRed],
  ['#ffffff', '#9be7ff', '#4f8fe8'],
  ['#ffffff', '#b6f5a0', '#4fae6a'],
  ['#ffffff', '#ffd86b', '#ff85b3'],
  ['#ffffff', '#d8b4ff', '#9c6bff'],
] as const;

const FLIGHT = 0.42;
const BLOOM = 1.45;
/** Tempo entre um fogo e o seguinte no mesmo ponto do céu. */
const BURST_PERIOD = 2.6;

/** Um fogo de artifício: sobe, abre em dois anéis coloridos e cai apagando. O centro é (0, 0). */
export function firework(seconds: number, index: number): Particle[] {
  const cycle = seconds / BURST_PERIOD + (index * 0.27 + luck(index, 1) * 0.15);
  const time = (((cycle % 1) + 1) % 1) * BURST_PERIOD;
  const round = Math.floor(cycle);
  if (time < FLIGHT) {
    const left = 1 - time / FLIGHT;
    return [0, 1, 2].map((tail) => ({
      x: 0,
      y: Math.round(left * left * 42) + tail * 2,
      width: tail === 0 ? 2 : 1,
      height: 2,
      color: tail === 0 ? '#ffffff' : WORLD.lantern,
    }));
  }
  const age = (time - FLIGHT) / BLOOM;
  if (age >= 1) {
    return [];
  }
  const colors = pick(BURST_COLORS, luck(index + round * 7, 2));
  const accent = pick(BURST_COLORS, luck(index + round * 11 + 3, 2));
  const reach = 22 + luck(index + round, 3) * 9;
  const spread = 1 - (1 - age) ** 3;
  const flash: Particle[] =
    age < 0.22
      ? [
          { x: -2, y: -2, width: 4, height: 4, color: '#ffffff' },
          { x: -4, y: -1, width: 8, height: 2, color: colors[1] },
          { x: -1, y: -4, width: 2, height: 8, color: colors[1] },
        ]
      : [];
  const rings = [16, 10].flatMap((sparks, ring) =>
    Array.from({ length: sparks }, (_, spark) => spark)
      // No fim da queda as faíscas somem uma a uma.
      .filter((spark) => age < 0.6 || luck(spark + ring * 31, 4) > (age - 0.6) / 0.4)
      .flatMap((spark) => {
        const angle = ((spark + ring * 0.5) / sparks) * Math.PI * 2;
        const radius = reach * spread * (ring === 0 ? 1 : 0.54);
        const sx = Math.round(Math.cos(angle) * radius);
        const sy = Math.round(Math.sin(angle) * radius + age * age * 11);
        const size = age < 0.55 ? 2 : 1;
        const palette = ring === 0 ? colors : accent;
        const color = pick(palette, Math.min(age * 1.15, 0.99));
        const head: Particle = { x: sx, y: sy, width: size, height: size, color };
        if (ring === 0 && age > 0.14 && age < 0.68 && spark % 2 === 0) {
          const trailX = Math.round(Math.cos(angle) * (radius * 0.8));
          const trailY = Math.round(Math.sin(angle) * (radius * 0.8) + age * age * 8);
          return [head, { x: trailX, y: trailY, width: 1, height: 1, color: palette[2] }];
        }
        return [head];
      }),
  );
  return [...flash, ...rings];
}
