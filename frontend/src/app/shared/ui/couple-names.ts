import { Component } from '@angular/core';

const WORDS = ['John', '&', 'Laila'] as const;

/**
 * Letreiro dos noivos, letra por letra. É só desenho: quem usa dá o texto acessível.
 * `--names-on: 0` recolhe as letras e `1` as faz cair com mola, uma a uma.
 */
@Component({
  selector: 'pm-couple-names',
  host: { 'aria-hidden': 'true' },
  template: `
    @for (word of words; track word.text) {
      <span class="word" [class.amp]="word.text === '&'">
        @for (letter of word.letters; track $index) {
          <span class="letter" [style.--i]="letter.order">{{ letter.char }}</span>
        }
      </span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0 0.28em;
      font-family: var(--font-display);
      font-size: var(--names-size, var(--text-display));
      font-weight: 700;
      line-height: 0.92;
      filter: drop-shadow(0 0.05em 0 var(--md-tertiary-container))
        drop-shadow(0 0.045em 0 var(--pm-ink));
    }
    .word {
      display: inline-flex;
      white-space: nowrap;
    }
    .letter {
      display: inline-block;
      /* Dois tons com corte seco, como letreiro de cartucho. */
      background: linear-gradient(var(--md-on-primary-container) 0 52%, var(--md-primary) 52%);
      background-clip: text;
      color: transparent;
      opacity: var(--names-on, 1);
      translate: 0 calc((1 - var(--names-on, 1)) * -0.7em);
      transition:
        translate var(--motion-spatial-slow),
        opacity var(--motion-effects-fast);
      transition-delay: calc(var(--i) * var(--names-on, 1) * 45ms);
    }
    .amp .letter {
      background: linear-gradient(var(--md-on-tertiary-container) 0 52%, var(--md-tertiary) 52%);
      background-clip: text;
    }
    @media (prefers-reduced-motion: reduce) {
      .letter {
        transition: none;
      }
    }
  `,
})
export class CoupleNames {
  protected readonly words = WORDS.map((text, word) => ({
    text,
    letters: Array.from(text, (char, index) => ({
      char,
      order: WORDS.slice(0, word).join('').length + index,
    })),
  }));
}
