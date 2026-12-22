import { Component, computed, input } from '@angular/core';

/** Monstrinhos originais em 12x12: `#` contorno, `o` corpo, `+` luz. */
const CREATURES = [
  // gosma
  `
............
....####....
..##++oo##..
.#++oooooo#.
.#+ooooooo#.
#oo#ooo#ooo#
#oo#ooo#ooo#
#oooooooooo#
#ooo###oooo#
#oooooooooo#
.##########.
............`,
  // fantasma
  `
....####....
..##++oo##..
.#++oooooo#.
.#+ooooooo#.
.#o##oo##o#.
.#o##oo##o#.
.#oooooooo#.
.#ooo##ooo#.
.#oooooooo#.
.#oooooooo#.
.#o##oo##o#.
..#..##..#..`,
  // cogumelo
  `
....####....
..##oooo##..
.#o++oooo+#.
#oo++ooo++o#
#ooooo+oooo#
#oo+ooooooo#
.##########.
..#++++++#..
..#+#++#+#..
..#++++++#..
..#++##++#..
...######...`,
  // gato
  `
.#........#.
.##......##.
.#o######o#.
.#oooooooo#.
.#o#oooo#o#.
.#o#oooo#o#.
.#oo+##+oo#.
.#oo++++oo#.
..#oooooo#..
.#oo++++oo#.
.#oo++++oo#.
..########..`,
  // broto
  `
..++....++..
..+++..+++..
.....++.....
....####....
..##oooo##..
.#oooooooo#.
#oo#oooo#oo#
#oo#oooo#oo#
#oooo##oooo#
#oooooooooo#
.#oooooooo#.
..########..`,
  // morcego
  `
............
.#...##...#.
##..#oo#..##
#o##oooo##o#
#oooooooooo#
#oo#oooo#oo#
#oo#oooo#oo#
#+oooooooo+#
.#+oo##oo+#.
..##oooo##..
....#oo#....
.....##.....`,
].map((bitmap) => ({
  ink: pixelPath(bitmap, '#'),
  body: pixelPath(bitmap, 'o'),
  light: pixelPath(bitmap, '+'),
}));

const TONES = [
  '--md-primary',
  '--md-secondary',
  '--md-tertiary',
  '--md-outline',
  '--md-error',
] as const;

function pixelPath(bitmap: string, pixel: string): string {
  return bitmap
    .trim()
    .split('\n')
    .flatMap((row, y) => Array.from(row, (cell, x) => (cell === pixel ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
}

function hash(text: string): number {
  return Array.from(text).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
}

/** Retrato decorativo de quem fala: o mesmo recado mostra sempre o mesmo monstrinho. */
@Component({
  selector: 'app-creature',
  host: { '[style.--creature-tone]': 'tone()' },
  template: `
    <svg viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true" focusable="false">
      <path class="body" [attr.d]="shape().body" />
      <path class="light" [attr.d]="shape().light" />
      <path class="ink" [attr.d]="shape().ink" />
    </svg>
  `,
  styles: `
    :host {
      display: block;
      width: 3rem;
      height: 3rem;
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
    }
    .body {
      fill: var(--creature-tone);
    }
    .light {
      fill: color-mix(in oklab, var(--creature-tone) 35%, white);
    }
    .ink {
      fill: var(--pm-ink);
    }
  `,
})
export class Creature {
  readonly seed = input.required<string>();
  private readonly number = computed(() => hash(this.seed()));
  protected readonly shape = computed(
    () => CREATURES[this.number() % CREATURES.length] ?? { ink: '', body: '', light: '' },
  );
  protected readonly tone = computed(
    () => `var(${TONES[Math.floor(this.number() / 7) % TONES.length] ?? TONES[0]})`,
  );
}
