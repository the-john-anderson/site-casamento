import { Component } from '@angular/core';

import { COUPLE_FRAME, COUPLE_PALETTE, JOHN, LAILA } from '../../shared/art/couple-sprites';
import {
  changedPixels,
  type PixelLayer,
  type PixelRows,
  toLayers,
} from '../../shared/art/pixel-art';
import { WORLD } from '../../shared/art/world-palette';
import {
  BRICKS,
  CLOUD_SHAPES,
  CLOUDS,
  COUPLE_AT,
  HOUSE_SHAPES,
  type HousePath,
  type HousePlace,
  HOUSES,
  LAMPS,
  PLAZA,
  PROPS,
  ROOFS,
  SCENE,
  type ScenePath,
  SKY,
  SKYLINE,
  STARS,
} from './title-scene-paths';

interface Actor {
  readonly place: string;
  readonly body: readonly PixelLayer[];
  /** Olhos fechados, por cima do corpo. */
  readonly eyelids: readonly PixelLayer[];
}

function actor(open: PixelRows, closed: PixelRows, left: number): Actor {
  return {
    place: `translate(${left} ${COUPLE_AT.y})`,
    body: toLayers(open, COUPLE_PALETTE),
    eyelids: toLayers(changedPixels(open, closed), COUPLE_PALETTE),
  };
}

function paint(paths: readonly ScenePath[]): readonly PixelLayer[] {
  return paths.map(({ tone, d }) => ({ color: WORLD[tone], d }));
}

function paintHouse({ shape, roof }: HousePlace): readonly PixelLayer[] {
  const { roof: tiles, roofDark, ridge } = ROOFS[roof];
  const colors: Readonly<Record<HousePath['tone'], string>> = {
    ...WORLD,
    roof: WORLD[tiles],
    roofDark: WORLD[roofDark],
    ridge: WORLD[ridge],
  };
  return HOUSE_SHAPES[shape].map(({ tone, d }) => ({ color: colors[tone], d }));
}

/** Praça da cidade no pôr do sol, com John e Laila de mãos dadas no meio. Fundo da tela de título. */
@Component({
  selector: 'app-title-scene',
  host: { 'aria-hidden': 'true' },
  templateUrl: './title-scene.html',
  styleUrl: './title-scene.css',
})
export class TitleScene {
  protected readonly world = WORLD;
  protected readonly viewBox = `0 0 ${SCENE.width} ${SCENE.height}`;
  protected readonly stars = STARS;
  protected readonly sky = paint(SKY);
  protected readonly clouds = CLOUDS.map(({ x, y, shape, drift }) => ({
    drift,
    place: `translate(${x} ${y})`,
    layers: paint(CLOUD_SHAPES[shape]),
  }));
  protected readonly skyline = paint(SKYLINE);
  protected readonly plaza = paint(PLAZA);
  protected readonly bricks = BRICKS.map((brick) => ({ ...brick, color: WORLD[brick.tone] }));
  protected readonly houses = HOUSES.map((house) => ({
    place: `translate(${house.x})`,
    layers: paintHouse(house),
  }));
  protected readonly props = paint(PROPS);
  protected readonly couple = [
    actor(JOHN.hold, JOHN['hold-blink'], COUPLE_AT.x),
    actor(LAILA.hold, LAILA['hold-blink'], COUPLE_AT.x + COUPLE_FRAME.width),
  ];
  protected readonly glows = LAMPS.map(
    ({ x, y }) =>
      `M${x - 9} ${y - 4}h18v8h-18zM${x - 7} ${y - 7}h14v14h-14zM${x - 4} ${y - 9}h8v18h-8z`,
  );
}
