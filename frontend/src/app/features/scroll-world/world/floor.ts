import { depthSpeed, SCENE_GAP, SHORE } from '../geometry';
import { type GroundRow, HALF_VIEW } from './horizon';
import { type InkName } from './inks';
import { drawn, seeded } from './pixmap';

/** Claro, médio, alternativo e rejunte de cada calçamento. */
type Paving = readonly [light: InkName, middle: InkName, other: InkName, joint: InkName];

const BRICK: Paving = ['brickPale', 'brickLight', 'brick', 'brickDark'];
const TERRACOTTA: Paving = ['brickLight', 'brickRed', 'brick', 'brickDark'];
const FLAGSTONE: Paving = ['stoneLight', 'stone', 'stoneLight', 'stoneShade'];

const LAST_SCENE = 2;
const BRICK_WIDTH = 17;
const CURB = 4;

/** Calçamento de um ponto: `x` é a distância ao centro da cena, na linha dos pés. */
function pavingAt(scene: number, x: number, depth: number): Paving {
  const ring = Math.hypot(x / 62, (depth - 1) / 15);
  if (scene === 0) {
    if (ring < 0.52) {
      return FLAGSTONE;
    }
    return ring < 0.72 ? TERRACOTTA : ring < 1 ? FLAGSTONE : BRICK;
  }
  if (scene === 1) {
    if (ring < 0.6) {
      return TERRACOTTA;
    }
    return ring < 0.92 ? FLAGSTONE : BRICK;
  }
  const altarBand = Math.abs(x);
  if (altarBand < 74) {
    return FLAGSTONE;
  }
  return altarBand < 84 ? TERRACOTTA : BRICK;
}

/** Altura da fiada: os tijolos crescem em direção a quem vê. */
function courseHeight(depth: number): number {
  return Math.round(3 + Math.max(0, depth - SHORE - CURB) * 0.09);
}

/** Uma fiada inteira, da primeira cena à última, na escala da própria distância. */
function course(depth: number, height: number, index: number): GroundRow {
  const speed = depthSpeed(depth + height / 2);
  const gap = SCENE_GAP * speed;
  const random = seeded(index + 11);
  const brick = Math.round(BRICK_WIDTH * speed);
  const map = drawn(Math.ceil(gap * LAST_SCENE) + HALF_VIEW * 2, height, (row) => {
    for (let left = index % 2 === 0 ? 0 : -Math.floor(brick / 2); left < row.width; left += brick) {
      const luck = random();
      for (let x = Math.max(left, 0); x < Math.min(left + brick, row.width); x += 1) {
        const scene = Math.min(Math.round((x - HALF_VIEW) / gap), LAST_SCENE);
        const fromCenter = (x - HALF_VIEW - scene * gap) / speed;
        const [light, middle, other, joint] = pavingAt(scene, fromCenter, depth + height / 2);
        const tone = luck < 0.26 ? other : luck > 0.9 ? light : middle;
        row.column(tone, x, 0, height);
        if (height > 3) {
          row.dot(light, x, 0);
        }
        row.dot(joint, x, height - 1);
        if (x === left + brick - 1) {
          row.column(joint, x, 0, height);
        }
      }
    }
    drawCarpet(row, depth, height, HALF_VIEW + gap * LAST_SCENE, speed);
    if (index === 0) {
      row.dither('shadow', 0, 0, row.width, height, 0.5);
    }
  });
  return { depth, map };
}

/** Tapete vermelho que sai do altar e vem na direção de quem vê. */
function drawCarpet(
  row: GroundRow['map'],
  depth: number,
  height: number,
  center: number,
  speed: number,
): void {
  const half = Math.round(25 * speed);
  const left = Math.round(center) - half;
  row.rect('roofRed', left, 0, half * 2, height);
  row.rect('roofRedDark', left, height - 1, half * 2);
  row.dither('roofRedLight', left + 3, 0, half * 2 - 6, 1, depth > 0 ? 0.5 : 0.25);
  const trim = Math.max(1, Math.round(1.6 * speed));
  for (const x of [left + 2, left + half * 2 - 2 - trim]) {
    row.rect('gold', x, 0, trim, height);
    row.rect('goldDark', x, height - 1, trim);
  }
  row.rect('outlineSoft', left - 1, 0, 1, height);
  row.rect('outlineSoft', left + half * 2, 0, 1, height);
}

/** Do meio-fio até `reach` pixels abaixo da linha dos pés. */
export function floorRows(reach: number): readonly GroundRow[] {
  const width = Math.ceil(SCENE_GAP * depthSpeed(SHORE) * LAST_SCENE) + HALF_VIEW * 2;
  const curb = drawn(width, CURB, (map) => {
    map.rect('stoneLight', 0, 0, width);
    map.rect('stone', 0, 1, width);
    map.rect('stoneShade', 0, 2, width);
    map.rect('stoneDark', 0, 3, width);
    for (let joint = 5; joint < width; joint += 22) {
      map.column('stoneDark', joint, 1, 2);
    }
  });
  const rows: GroundRow[] = [{ depth: SHORE, map: curb }];
  for (let depth = SHORE + CURB, index = 0; depth < reach; index += 1) {
    const height = courseHeight(depth);
    rows.push(course(depth, height, index));
    depth += height;
  }
  return rows;
}
