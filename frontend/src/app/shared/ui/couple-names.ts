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
          <span class="letter" [attr.data-char]="letter.char" [style.--i]="letter.order">{{
            letter.char
          }}</span>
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
    }
    .word {
      display: inline-flex;
      white-space: nowrap;
    }
    .letter {
      position: relative;
      display: inline-block;
      color: var(--md-tertiary-container);
      text-shadow:
        0 0.05em 0 var(--md-tertiary-container),
        0 0.095em 0 var(--pm-ink);
      opacity: var(--names-on, 1);
      translate: 0 calc((1 - var(--names-on, 1)) * -0.7em);
      transition:
        translate var(--motion-spatial-slow),
        opacity var(--motion-effects-fast);
      transition-delay: calc(var(--i) * var(--names-on, 1) * 45ms);
    }
    /* Dois tons com corte seco, como letreiro de cartucho. */
    .letter::after {
      position: absolute;
      inset: 0;
      background: linear-gradient(var(--md-on-primary-container) 0 52%, var(--md-primary) 52%);
      background-clip: text;
      color: transparent;
      text-shadow: none;
      content: attr(data-char);
    }
    .amp .letter::after {
      background: linear-gradient(var(--md-on-tertiary-container) 0 52%, var(--md-tertiary) 52%);
      background-clip: text;
    }
    /* Sem isto o contraste alto do sistema põe um fundo em cada letra, por cima da data. */
    @media (forced-colors: active) {
      .letter {
        color: CanvasText;
        text-shadow: none;
        forced-color-adjust: none;
      }
      .letter::after {
        display: none;
      }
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
