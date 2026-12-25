import { JOHN, LAILA } from '../../../shared/art/couple-sprites';
import { contextOf, type FakeContext, stubCanvas } from '../testing/fake-canvas';
import { CUES } from '../timeline';
import { ActorArt, Stamp } from './bake';
import { bakeSeam, SEAM_HEIGHT } from './glow';
import { HORIZON, SHORE } from '../geometry';
import { floorRows } from './floor';
import { seaRows } from './horizon';
import { drawn } from './pixmap';
import { Scene, type SceneSize } from './scene';

const PHONE: SceneSize = { width: 155, height: 318, feet: 210 };
const WIDE: SceneSize = { width: 384, height: 216, feet: 162 };

function paint(scene: Scene, size: SceneSize, progress: number, seconds = 0, lively = true) {
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas sem contexto.');
  }
  scene.paint(context, size, { progress, seconds, lively });
  return contextOf(canvas);
}

/** Tudo que apareceu, sem a identidade dos canvas, para comparar dois quadros. */
function trace({ drawings, rects }: FakeContext): unknown {
  return { drawings: drawings.map(({ args, alpha }) => ({ args, alpha })), rects };
}

describe('Scene', () => {
  beforeEach(stubCanvas);
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([PHONE, WIDE])('carimba tudo em coordenadas inteiras, da praça ao altar', (size) => {
    const scene = new Scene();
    for (let step = 0; step <= 50; step += 1) {
      const { drawings, rects, globalAlpha } = paint(scene, size, step / 50, step * 0.37);
      expect(drawings.length).toBeGreaterThan(20);
      expect(drawings.every(({ args }) => args.every(Number.isInteger))).toBe(true);
      expect(rects.every(({ x, y }) => Number.isInteger(x) && Number.isInteger(y))).toBe(true);
      expect(globalAlpha).toBe(1);
    }
  });

  it('não guarda estado: o mesmo momento sai igual, venha de onde vier a rolagem', () => {
    const scene = new Scene();
    const first = trace(paint(scene, PHONE, 0.6, 4));
    paint(scene, PHONE, 0.1, 9);
    paint(scene, PHONE, 0.95, 12);
    expect(trace(paint(scene, PHONE, 0.6, 4))).toEqual(first);
  });

  it('parada, ignora o relógio e não solta partículas', () => {
    const scene = new Scene();
    for (const progress of [0.22, 0.6, 0.94]) {
      expect(trace(paint(scene, WIDE, progress, 0, false))).toEqual(
        trace(paint(scene, WIDE, progress, 50, false)),
      );
    }
    const still = paint(scene, WIDE, 0.94, 0, false).rects.length;
    expect(paint(scene, WIDE, 0.94, 0, true).rects.length).toBeGreaterThan(still + 40);
  });

  it('assa cada desenho uma vez só: rolar de volta não cria canvas novo', () => {
    const scene = new Scene();
    for (let step = 0; step <= 20; step += 1) {
      paint(scene, PHONE, step / 20, 1);
    }
    const create = vi.spyOn(document, 'createElement');
    for (let step = 20; step >= 0; step -= 1) {
      paint(scene, PHONE, step / 20, 1);
    }
    // Sobra só o canvas de cada chamada do próprio teste.
    expect(create).toHaveBeenCalledTimes(21);
  });

  it('adianta em fatias tudo o que a rolagem vai precisar', () => {
    const scene = new Scene();
    paint(scene, PHONE, 0);
    let slices = 0;
    let done = false;
    while (!done) {
      let budget = 10;
      done = scene.prepare(() => budget-- > 0);
      slices += 1;
    }
    expect(slices).toBeGreaterThan(5);
    const create = vi.spyOn(document, 'createElement');
    paint(scene, PHONE, 0.5);
    paint(scene, PHONE, CUES.clear);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('no fim o rodapé se dissolve no índigo do site', () => {
    const scene = new Scene();
    const bottom = (progress: number): number[] =>
      paint(scene, PHONE, progress)
        .drawings.filter(({ image }) => (image as HTMLCanvasElement).height === SEAM_HEIGHT)
        .filter(({ args }) => args.length === 2 && args[0] === 0)
        .map(({ args }) => args[1] ?? 0);
    expect(bottom(0.5)).toEqual([]);
    expect(bottom(1)).toEqual([PHONE.height - SEAM_HEIGHT]);
    const seam = contextOf(bakeSeam(8));
    const lastRow = seam.rects.filter(({ y }) => y === SEAM_HEIGHT - 1);
    expect(lastRow).toHaveLength(8);
    expect(lastRow[0]?.color).toBe('#1c1838');
  });
});

describe('peças assadas', () => {
  beforeEach(stubCanvas);
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('um canvas por luz, reaproveitado', () => {
    const stamp = new Stamp(
      drawn(5, 3, (map) => {
        map.rect('gold', 0, 0, 5, 3);
      }),
    );
    expect(stamp.sheet('day')).toBe(stamp.sheet('day'));
    expect(stamp.sheet('night')).not.toBe(stamp.sheet('day'));
    expect(stamp.sheet('day').width).toBe(5);
  });

  it('os noivos têm quadro normal e espelhado', () => {
    const laila = new ActorArt(LAILA);
    expect(laila.sheet('walk-1', true)).not.toBe(laila.sheet('walk-1', false));
    expect(laila.sheet('walk-1', true)).toBe(laila.sheet('walk-1', true));
    expect(new ActorArt(JOHN).tasks()).toHaveLength(Object.keys(JOHN).length);
  });
});

describe('chão e mar', () => {
  it('cobrem do horizonte ao pé da tela sem buraco entre as fiadas', () => {
    for (const rows of [seaRows(HORIZON, SHORE), floorRows(108)]) {
      rows.slice(1).forEach((row, index) => {
        const above = rows[index];
        expect(row.depth).toBe((above?.depth ?? 0) + (above?.map.height ?? 0));
      });
    }
    expect(seaRows(HORIZON, SHORE)[0]?.depth).toBeLessThanOrEqual(HORIZON + 1);
    expect(floorRows(108)[0]?.depth).toBe(SHORE);
    const last = floorRows(108).at(-1);
    expect((last?.depth ?? 0) + (last?.map.height ?? 0)).toBeGreaterThanOrEqual(108);
  });
});
