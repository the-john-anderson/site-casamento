import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Couple, type CouplePose } from '../ui/couple';
import { COUPLE_FRAME, COUPLE_PALETTE, JOHN, LAILA } from './couple-sprites';
import { type PixelRows } from './pixel-art';

const WALK = ['walk-1', 'walk-2', 'walk-3', 'walk-4'] as const;
const JOHN_POSES = [...WALK, 'front', 'blink', 'hold', 'hold-blink', 'kneel', 'cheer'] as const;
const LAILA_POSES = [
  ...WALK,
  'front',
  'blink',
  'hold',
  'hold-blink',
  'surprised',
  'cheer',
] as const;

const frames: readonly (readonly [string, PixelRows])[] = [
  ...JOHN_POSES.map((pose) => [`John ${pose}`, JOHN[pose]] as const),
  ...LAILA_POSES.map((pose) => [`Laila ${pose}`, LAILA[pose]] as const),
];

const colorsOf = (rows: PixelRows): ReadonlySet<string> => new Set(rows.join('').match(/[^.]/g));

const top = (rows: PixelRows): number => rows.findIndex((row) => /[^.]/.test(row));

/** Linhas em que o desenho encosta na borda que os dois quadros dividem. */
const touching = (rows: PixelRows, side: 'left' | 'right'): readonly number[] =>
  rows.flatMap((row, y) => (row.at(side === 'left' ? 0 : -1) === '.' ? [] : [y]));

const changedRows = (from: PixelRows, to: PixelRows): readonly number[] =>
  to.flatMap((row, y) => (row === from[y] ? [] : [y]));

describe('quadros dos noivos', () => {
  it('têm todas as poses, e nenhuma a mais', () => {
    expect(Object.keys(JOHN).sort()).toEqual([...JOHN_POSES].sort());
    expect(Object.keys(LAILA).sort()).toEqual([...LAILA_POSES].sort());
  });

  it.each(frames)('%s tem 32x48, só cores da paleta e os pés no chão', (_, rows) => {
    expect(rows).toHaveLength(COUPLE_FRAME.height);
    expect(rows.every((row) => row.length === COUPLE_FRAME.width)).toBe(true);
    const unknown = [...colorsOf(rows)].filter((color) => !(color in COUPLE_PALETTE));
    expect(unknown).toEqual([]);
    expect(rows.at(-1)).toMatch(/[^.]/);
  });

  it('a paleta não guarda cor sem uso', () => {
    const used = new Set(frames.flatMap(([, rows]) => [...colorsOf(rows)]));
    expect(Object.keys(COUPLE_PALETTE).filter((color) => !used.has(color))).toEqual([]);
  });

  it.each(['front', 'blink', 'hold', 'hold-blink', 'cheer', ...WALK] as const)(
    '%s: John é 4 pixels mais alto que Laila',
    (pose) => {
      expect(top(LAILA[pose]) - top(JOHN[pose])).toBe(4);
    },
  );

  it.each([
    ['John', JOHN],
    ['Laila', LAILA],
  ])('%s anda com quatro quadros diferentes e balança 1 pixel', (_, poses) => {
    expect(new Set(WALK.map((pose) => poses[pose].join('\n'))).size).toBe(4);
    const [first, second, third, fourth] = WALK.map((pose) => top(poses[pose]));
    expect(first).toBe(third);
    expect(second).toBe(fourth);
    expect(first).toBe((second ?? 0) + 1);
  });

  it.each(['hold', 'cheer'] as const)('%s: as mãos se encontram na borda dos quadros', (pose) => {
    const john = touching(JOHN[pose], 'right');
    const laila = touching(LAILA[pose], 'left');
    expect(john.filter((y) => laila.includes(y)).length).toBeGreaterThanOrEqual(2);
  });

  it('John se ajoelha mais baixo que a Laila em pé', () => {
    expect(top(JOHN.kneel)).toBeGreaterThan(top(LAILA.surprised));
  });

  it.each([
    ['John', JOHN],
    ['Laila', LAILA],
  ])('%s pisca mexendo só nos olhos', (_, poses) => {
    for (const [open, closed] of [
      [poses.front, poses.blink],
      [poses.hold, poses['hold-blink']],
    ] as const) {
      const rows = changedRows(open, closed);
      expect(rows.length).toBeGreaterThanOrEqual(2);
      expect(rows.length).toBeLessThanOrEqual(5);
    }
  });
});

describe('pm-couple', () => {
  @Component({ imports: [Couple], template: '<pm-couple [pose]="pose()" />' })
  class Host {
    readonly pose = signal<CouplePose>('hold');
  }

  it('desenha os dois em cada pose, sem falar com o leitor de tela', async () => {
    const fixture = TestBed.createComponent(Host);
    const seen = new Set<string>();
    for (const pose of ['front', 'hold', 'cheer'] as const) {
      fixture.componentInstance.pose.set(pose);
      await fixture.whenStable();
      const host = (fixture.nativeElement as HTMLElement).querySelector('pm-couple');
      expect(host?.getAttribute('aria-hidden')).toBe('true');
      expect(host?.querySelectorAll('svg > path').length).toBeGreaterThan(5);
      expect(host?.querySelectorAll('svg > g > path').length).toBeGreaterThan(5);
      const paths = [...(host?.querySelectorAll('path') ?? [])];
      seen.add(paths.map((path) => path.getAttribute('d')).join());
    }
    expect(seen.size).toBe(3);
  });
});
