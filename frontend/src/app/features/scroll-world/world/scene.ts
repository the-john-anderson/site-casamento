import {
  COUPLE_FRAME,
  JOHN,
  type JohnPose,
  LAILA,
  type LailaPose,
} from '../../../shared/art/couple-sprites';
import { WORLD } from '../../../shared/art/world-palette';
import { depthSpeed, HORIZON, SCENE_GAP, SHORE } from '../geometry';
import { type Actor, cameraAt, coupleAt, CUES, lightAt, type LightMix, ramp } from '../timeline';
import { ALTAR, ALTAR_CENTER, ALTAR_LANTERNS } from './altar';
import { ActorArt, createSheet, Stamp } from './bake';
import { BALLOONS, GLINTS, HEARTS, MOON, SHADOW } from './effects';
import { floorRows } from './floor';
import { bakeHalo, bakeSeam, bakeSun, SEAM_HEIGHT, SUN_RADIUS } from './glow';
import {
  CLOUDS,
  type GroundRow,
  HALF_VIEW,
  SEA_PERIOD,
  seaRows,
  SKYLINE,
  SKYLINE_LEFT,
} from './horizon';
import { LIGHTS } from './inks';
import { confetti, firework, goldDust, luck, type Particle } from './particles';
import { type Pixmap } from './pixmap';
import {
  BENCH,
  BRICK_BLOCK,
  COINS,
  FENCE,
  LAMP,
  PLANTER,
  POPCORN_CART,
  PRIZE_BLOCK,
  SIGN,
  TELESCOPE,
} from './props';
import { paintSky, SKY_TILE, skyColors } from './sky';
import { CLOCK, RAILING, TOWN, TOWN_CENTER } from './town';

export interface SceneSize {
  readonly width: number;
  readonly height: number;
  /** Linha dos pés dos noivos. */
  readonly feet: number;
}

export interface Moment {
  readonly progress: number;
  readonly seconds: number;
  /** Com `false`, a cena sai parada e sem partículas. */
  readonly lively: boolean;
}

interface BakedRow {
  readonly depth: number;
  readonly stamp: Stamp;
}

const PROPS = [
  { art: 'fence', scene: 0, x: -162, depth: -13 },
  { art: 'bench', scene: 0, x: -118, depth: -9 },
  { art: 'planter', scene: 0, x: -92, depth: -8 },
  { art: 'lamp', scene: 0, x: -58, depth: -11 },
  { art: 'sign', scene: 0, x: 56, depth: -8 },
  { art: 'lamp', scene: 0, x: 104, depth: -11 },
  { art: 'planter', scene: 0, x: 134, depth: -8 },
  { art: 'fence', scene: 0, x: 162, depth: -13 },
  { art: 'cart', scene: 0, x: 196, depth: -7 },
  { art: 'lamp', scene: 1, x: -56, depth: -11 },
  { art: 'lamp', scene: 1, x: 56, depth: -11 },
  { art: 'bench', scene: 1, x: -108, depth: -9 },
  { art: 'telescope', scene: 1, x: 98, depth: -10 },
  { art: 'planter', scene: 1, x: 138, depth: -8 },
  { art: 'lamp', scene: 1, x: 172, depth: -11 },
  { art: 'lamp', scene: 2, x: -148, depth: -11 },
  { art: 'lamp', scene: 2, x: -84, depth: -11 },
  { art: 'planter', scene: 2, x: -58, depth: -8 },
  { art: 'planter', scene: 2, x: 58, depth: -8 },
  { art: 'lamp', scene: 2, x: 84, depth: -11 },
  { art: 'lamp', scene: 2, x: 148, depth: -11 },
] as const;

const BLOCKS = [
  { art: 'brick', x: -66 },
  { art: 'prize', x: -48 },
  { art: 'brick', x: -30 },
  { art: 'brick', x: -138 },
  { art: 'prize', x: -120 },
  { art: 'prize', x: 122 },
  { art: 'brick', x: 140 },
] as const;

const ART = {
  skyline: SKYLINE,
  town: TOWN,
  railing: RAILING,
  altar: ALTAR,
  fence: FENCE,
  bench: BENCH,
  brick: BRICK_BLOCK,
  prize: PRIZE_BLOCK,
  lamp: LAMP,
  planter: PLANTER,
  cart: POPCORN_CART,
  sign: SIGN,
  telescope: TELESCOPE,
  moon: MOON,
  shadow: SHADOW,
} as const;

function stamps<Name extends string>(
  art: Readonly<Record<Name, Pixmap>>,
): Readonly<Record<Name, Stamp>> {
  return Object.fromEntries(
    Object.entries<Pixmap>(art).map(([name, map]) => [name, new Stamp(map)]),
  ) as Record<Name, Stamp>;
}

const toStamp = (map: Pixmap): Stamp => new Stamp(map);

/** Pinta a história em qualquer ponto dela. Não guarda estado de cena entre um quadro e outro. */
export class Scene {
  private readonly art = stamps(ART);
  private readonly halos = {
    lamp: bakeHalo(WORLD.lantern, WORLD.lanternGlow, 18),
    sconce: bakeHalo(WORLD.lantern, WORLD.lanternGlow, 15),
    rose: bakeHalo(WORLD.flowerPink, WORLD.flowerRed, 14),
    moon: bakeHalo(WORLD.star, '#90a4ff', 16),
    ring: bakeHalo(WORLD.gold, WORLD.lantern, 10),
  };
  private readonly sun = bakeSun();
  private seam: HTMLCanvasElement | null = null;
  private readonly clouds = CLOUDS.map(toStamp);
  private readonly coins = COINS.map(toStamp);
  private readonly hearts = HEARTS.map(toStamp);
  private readonly balloons = BALLOONS.map(toStamp);
  private readonly glints = GLINTS.map(toStamp);
  private readonly sea = toBakedRows(seaRows(HORIZON, SHORE));
  private readonly john = new ActorArt(JOHN);
  private readonly laila = new ActorArt(LAILA);
  private floor: readonly BakedRow[] = [];
  private floorReach = 0;
  /** Desenhos que ainda vão precisar de canvas, na ordem em que a história os mostra. */
  private readonly backlog: (() => void)[] = [];
  private readonly strip = createSheet(SKY_TILE, 1);
  private skyKey = '';
  private skyPattern: CanvasPattern | null = null;

  constructor() {
    const { hearts, balloons, glints, clouds, coins, john, laila } = this;
    this.prepareLater([
      ...clouds,
      ...coins,
      ...Object.values(this.art),
      ...this.sea.map(({ stamp }) => stamp),
      ...hearts,
      ...balloons,
      ...glints,
    ]);
    this.backlog.push(...john.tasks(), ...laila.tasks());
  }

  /**
   * Adianta os desenhos que faltam enquanto houver tempo livre, para nenhum quadro da rolagem pagar
   * por eles. Devolve `true` quando acaba.
   */
  prepare(hasTime: () => boolean): boolean {
    while (this.backlog.length > 0 && hasTime()) {
      this.backlog.shift()?.();
    }
    return this.backlog.length === 0;
  }

  paint(context: CanvasRenderingContext2D, size: SceneSize, moment: Moment): void {
    const { progress, seconds, lively } = moment;
    const { width, height, feet } = size;
    const center = Math.floor(width / 2);
    const camera = cameraAt(progress);
    const light = lightAt(progress);
    const horizon = feet + HORIZON;
    const shore = feet + SHORE;
    const glow = ramp(progress, 0.36, 0.5);
    const ambient = lively ? seconds + progress * 34 : 0;
    const pen = new Pen(context, light);
    context.imageSmoothingEnabled = false;

    this.paintSky(context, width, horizon + 1, progress, seconds, lively);
    this.paintClouds(pen, size, camera, ambient);
    pen.stamp(
      this.art.skyline,
      center - SKYLINE_LEFT - Math.round(camera * 0.08),
      horizon + 1 - this.art.skyline.height,
    );
    for (const { depth, stamp } of this.sea) {
      const drift =
        camera * depthSpeed(depth) + (lively ? ambient * (2.6 + (depth - HORIZON) / 9) : 0);
      pen.slice(
        stamp,
        HALF_VIEW - center + (((Math.round(drift) % SEA_PERIOD) + SEA_PERIOD) % SEA_PERIOD),
        width,
        0,
        feet + depth,
      );
    }

    const wall = camera * depthSpeed(SHORE);
    const townLeft = Math.round(center - TOWN_CENTER - wall);
    pen.stamp(this.art.town, townLeft, shore - this.art.town.height + 1);
    this.paintClock(
      context,
      townLeft + CLOCK.x,
      shore - this.art.town.height + 1 + CLOCK.y,
      progress,
    );

    const altarWorldX = Math.round(SCENE_GAP * 2 * depthSpeed(SHORE));
    const altarLeft = Math.round(center + altarWorldX - ALTAR_CENTER - wall);
    const altarTop = shore - this.art.altar.height + 1;
    // Mureta contínua ligando a praça ao mirante e seguindo dos dois lados do templo-altar.
    pen.stamp(
      this.art.railing,
      Math.round(center + 130 - wall),
      shore - this.art.railing.height + 1,
    );
    pen.stamp(
      this.art.railing,
      Math.round(center + altarWorldX + ALTAR_CENTER - 14 - wall),
      shore - this.art.railing.height + 1,
    );
    pen.stamp(this.art.altar, altarLeft, altarTop);
    if (glow > 0) {
      for (const [index, lantern] of ALTAR_LANTERNS.entries()) {
        const lx = altarLeft + lantern.x;
        const ly = altarTop + lantern.y;
        if (lx > -24 && lx < width + 24) {
          shine(context, index === 2 ? this.halos.rose : this.halos.sconce, lx, ly, glow * 0.9);
        }
      }
    }

    this.reachFloor(height - feet);
    for (const { depth, stamp } of this.floor) {
      const speed = depthSpeed(depth + stamp.height / 2);
      pen.slice(stamp, HALF_VIEW - center + Math.round(camera * speed), width, 0, feet + depth);
    }

    for (const { art, scene, x, depth } of PROPS) {
      const stamp = this.art[art];
      const left = center + x + (scene * SCENE_GAP - camera) * depthSpeed(depth) - stamp.width / 2;
      const sx = Math.round(left);
      const sy = feet + depth - stamp.height + 1;
      if (sx + stamp.width < -24 || sx > width + 24) {
        continue;
      }
      pen.stamp(stamp, sx, sy);
      if (art === 'lamp' && glow > 0) {
        shine(context, this.halos.lamp, sx + 8, sy + 11, glow);
      }
    }

    for (const [index, { art, x }] of BLOCKS.entries()) {
      const bob = lively && art === 'prize' ? Math.round(Math.sin(ambient * 2 + index)) : 0;
      const bx = Math.round(center + x - camera * 0.85) - 9;
      if (bx > -24 && bx < width + 24) {
        pen.stamp(this.art[art], bx, feet - 104 + bob);
      }
    }
    const spin = lively ? Math.floor(ambient * 5.5) : 0;
    [26, 38, 50, 62].forEach((x, index) => {
      const coin = this.coins[[0, 1, 2, 1][(spin + index) % 4] ?? 0];
      const cx = Math.round(center + x - camera * 0.85) - 5;
      if (coin && cx > -16 && cx < width + 16) {
        const arc = [6, 0, 0, 6][index] ?? 0;
        pen.stamp(coin, cx, feet - 106 + arc);
      }
    });

    const couple = coupleAt(progress, width);
    for (const { x } of [couple.john, couple.laila]) {
      context.globalAlpha = 0.35;
      context.drawImage(this.art.shadow.sheet('day'), Math.round(center + x) - 14, feet - 4);
      context.globalAlpha = 1;
    }
    paintActor(context, this.john, couple.john, center, feet);
    paintActor(context, this.laila, couple.laila, center, feet);
    this.paintFeelings(context, pen, center, feet, progress, ambient, lively);

    if (lively) {
      this.paintParticles(context, size, center, progress, seconds);
    }

    const seam = ramp(progress, 0.88, 1);
    if (seam > 0) {
      if (this.seam?.width !== width) {
        this.seam = bakeSeam(width);
      }
      context.drawImage(this.seam, 0, height - Math.round(SEAM_HEIGHT * seam));
    }
  }

  private paintSky(
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    progress: number,
    seconds: number,
    lively: boolean,
  ): void {
    const safeHeight = Math.max(height, 1);
    const quantized = Math.round(progress * 250);
    const nextKey = `${safeHeight}:${quantized}`;
    if (nextKey !== this.skyKey || !this.skyPattern) {
      if (this.strip.height !== safeHeight) {
        this.strip.height = safeHeight;
      }
      const brush = this.strip.getContext('2d');
      if (brush) {
        const image = brush.createImageData(SKY_TILE, safeHeight);
        paintSky(image.data, safeHeight, skyColors(progress));
        brush.putImageData(image, 0, 0);
        this.skyPattern = context.createPattern(this.strip, 'repeat');
        this.skyKey = nextKey;
      }
    }
    if (this.skyPattern) {
      context.fillStyle = this.skyPattern;
      context.fillRect(0, 0, width, safeHeight);
    }

    // Sol poente na Fase 2.
    const dawn = ramp(progress, CUES.leaveSquare, CUES.reachOverlook);
    const sink = ramp(progress, CUES.yes, 0.74);
    if (dawn > 0 && sink < 1) {
      const x = Math.round(width / 2 + (1 - dawn) * 96);
      const y = Math.round(safeHeight - 9 - (1 - dawn) * 110 + sink * 44);
      context.drawImage(this.sun, x - SUN_RADIUS, y - SUN_RADIUS);
    }

    // Estrelas surgindo no entardecer e brilhando na noite do altar.
    const night = ramp(progress, 0.46, 0.78);
    if (night > 0) {
      context.fillStyle = WORLD.star;
      for (let star = 0; star < 96; star += 1) {
        if (luck(star, 9) < night) {
          const big = luck(star, 8) > 0.86;
          const x = Math.floor(luck(star, 6) * 384) - 192 + Math.floor(width / 2);
          const y = Math.floor(luck(star, 7) * Math.max(safeHeight - 30, 12));
          // Piscada bem lenta (< 1.5 Hz) para dar vida sem incomodar.
          const twinkle =
            lively && star % 5 === 0 ? (Math.floor(seconds * 1.4 + star) % 2 === 0 ? 1 : 0.45) : 1;
          context.globalAlpha = twinkle;
          context.fillRect(x, y, 1, 1);
          if (big) {
            context.globalAlpha = 0.48 * twinkle;
            context.fillRect(x - 1, y, 3, 1);
            context.fillRect(x, y - 1, 1, 3);
          }
        }
      }
      context.globalAlpha = 1;
    }

    // Lua crescente 16-bit na Fase 3.
    const moonAlpha = ramp(progress, 0.72, 0.84);
    if (moonAlpha > 0) {
      const mx = Math.round(width / 2 + Math.min(width * 0.36, 134));
      const my = Math.max(18, Math.round(safeHeight * 0.22));
      shine(context, this.halos.moon, mx, my, moonAlpha * 0.5);
      context.globalAlpha = moonAlpha;
      context.drawImage(this.art.moon.sheet('night'), mx - 6, my - 5);
      context.globalAlpha = 1;
    }
  }

  private paintClouds(pen: Pen, size: SceneSize, camera: number, seconds: number): void {
    const span = 460;
    const sky = size.feet + HORIZON;
    [
      { shape: 0, x: 40, y: 0.42, speed: 0.16 },
      { shape: 1, x: 170, y: 0.2, speed: 0.1 },
      { shape: 2, x: 250, y: 0.52, speed: 0.07 },
      { shape: 0, x: 330, y: 0.3, speed: 0.16 },
      { shape: 1, x: 410, y: 0.5, speed: 0.1 },
      { shape: 2, x: 120, y: 0.1, speed: 0.07 },
    ].forEach(({ shape, x, y, speed }) => {
      const stamp = this.clouds[shape];
      if (stamp) {
        const place = x - camera * speed - seconds * speed * 12;
        const wrapped = ((place % span) + span) % span;
        pen.stamp(
          stamp,
          Math.round(wrapped - 70 + (size.width - 384) / 2),
          Math.round(sky * y) + 4,
        );
      }
    });
  }

  private paintClock(
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    progress: number,
  ): void {
    const hours = 4 + ramp(progress, 0, 0.5) * 2.2;
    context.fillStyle = '#6a4152';
    hand(context, x, y, (hours / 12) * Math.PI * 2, 4);
    hand(context, x, y, hours * Math.PI * 2, 6);
  }

  private paintFeelings(
    context: CanvasRenderingContext2D,
    pen: Pen,
    center: number,
    feet: number,
    progress: number,
    ambient: number,
    lively: boolean,
  ): void {
    if (progress >= CUES.hearts && progress < CUES.leaveSquare) {
      const size = Math.min(2, Math.floor(ramp(progress, CUES.hearts, CUES.hearts + 0.025) * 3));
      const heart = this.hearts[size];
      if (heart) {
        const beat = lively && Math.floor(ambient * 2.4) % 2 === 0 ? 1 : 0;
        pen.stamp(heart, center - Math.floor(heart.width / 2), feet - 62 - heart.height / 2 - beat);
      }
    }
    if (progress >= CUES.surprise && progress < CUES.leaveOverlook) {
      const balloon = this.balloons[progress < CUES.yes ? 0 : 1];
      if (balloon) {
        pen.stamp(balloon, center + 12, feet - 68);
      }
    }
    if (progress >= CUES.kneel && progress < CUES.leaveOverlook) {
      const step = lively ? Math.floor(ambient * 5) % 6 : 2;
      const glint = this.glints[[0, 1, 2, 1, 0, 0][step] ?? 0];
      const gx = center - 3;
      const gy = feet - 24;
      shine(context, this.halos.ring, gx, gy, 0.8);
      if (glint) {
        pen.stamp(glint, gx - Math.floor(glint.width / 2), gy - Math.floor(glint.height / 2));
      }
    }
  }

  private paintParticles(
    context: CanvasRenderingContext2D,
    { width, height, feet }: SceneSize,
    center: number,
    progress: number,
    seconds: number,
  ): void {
    if (progress >= CUES.kneel && progress < CUES.leaveOverlook) {
      dots(context, goldDust(seconds, 32), center, feet);
    }
    if (progress >= 0.8) {
      dots(context, confetti(seconds, Math.max(28, Math.round(width / 5)), width, height), 0, 0);
      const reach = Math.min(width / 2 - 18, 142);
      const horizon = feet + HORIZON;
      const burstY = height > width ? Math.max(36, horizon - 38) : Math.max(24, horizon - 40);
      [-0.88, 0.88, -0.52, 0.54, 0.04].forEach((side, index) => {
        dots(
          context,
          firework(seconds, index),
          Math.round(center + side * reach),
          Math.round(burstY + (luck(index, 12) - 0.5) * 20),
        );
      });
    }
  }

  private reachFloor(reach: number): void {
    if (reach > this.floorReach) {
      this.floorReach = reach;
      this.floor = toBakedRows(floorRows(reach));
      this.prepareLater(this.floor.map(({ stamp }) => stamp));
    }
  }

  private prepareLater(stamps: readonly Stamp[]): void {
    for (const light of LIGHTS) {
      this.backlog.push(...stamps.map((stamp) => () => stamp.sheet(light)));
    }
  }
}

/** Carimba um halo com o centro em (x, y) e a força do momento. */
function shine(
  context: CanvasRenderingContext2D,
  halo: HTMLCanvasElement,
  x: number,
  y: number,
  strength: number,
): void {
  context.globalAlpha = strength;
  context.drawImage(halo, x - halo.width / 2, y - halo.height / 2);
  context.globalAlpha = 1;
}

function hand(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
): void {
  for (let step = 0; step <= length; step += 1) {
    context.fillRect(
      Math.round(x - 0.5 + Math.sin(angle) * step),
      Math.round(y - 0.5 - Math.cos(angle) * step),
      1,
      1,
    );
  }
}

function dots(
  context: CanvasRenderingContext2D,
  particles: readonly Particle[],
  x: number,
  y: number,
): void {
  for (const particle of particles) {
    context.fillStyle = particle.color;
    context.fillRect(x + particle.x, y + particle.y, particle.width, particle.height);
  }
}

function paintActor<Pose extends JohnPose | LailaPose>(
  context: CanvasRenderingContext2D,
  art: ActorArt<Pose>,
  actor: Actor<Pose>,
  center: number,
  feet: number,
): void {
  context.drawImage(
    art.sheet(actor.pose, actor.mirrored),
    Math.round(center + actor.x) - COUPLE_FRAME.width / 2,
    feet - COUPLE_FRAME.height + 1,
  );
}

function toBakedRows(rows: readonly GroundRow[]): readonly BakedRow[] {
  return rows.map(({ depth, map }) => ({ depth, stamp: new Stamp(map) }));
}

/** Carimba os desenhos na luz do momento, sempre em coordenadas inteiras. */
class Pen {
  constructor(
    private readonly context: CanvasRenderingContext2D,
    private readonly light: LightMix,
  ) {}

  stamp(stamp: Stamp, x: number, y: number): void {
    this.slice(stamp, 0, stamp.width, x, y);
  }

  slice(stamp: Stamp, left: number, width: number, x: number, y: number): void {
    const { from, to, ratio } = this.light;
    const { context } = this;
    if (x >= context.canvas.width || x + width <= 0) {
      return;
    }
    const top = Math.round(y);
    if (ratio < 1) {
      context.drawImage(
        stamp.sheet(from),
        left,
        0,
        width,
        stamp.height,
        x,
        top,
        width,
        stamp.height,
      );
    }
    if (ratio > 0) {
      context.globalAlpha = ratio;
      context.drawImage(stamp.sheet(to), left, 0, width, stamp.height, x, top, width, stamp.height);
      context.globalAlpha = 1;
    }
  }
}
