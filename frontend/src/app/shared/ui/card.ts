import { booleanAttribute, Component, input } from '@angular/core';

export type CardVariant = 'filled' | 'outlined' | 'paper';

/** Superfície de conteúdo. `paper` é a caixa de texto clara de RPG. */
@Component({
  selector: 'pm-card, [pmCard]',
  host: {
    '[attr.data-variant]': 'variant()',
    '[class.interactive]': 'interactive()',
  },
  template: `<ng-content />`,
  styles: `
    @layer components {
      :host {
        display: block;
        padding: var(--card-padding, 1.25rem);
        border: 2px solid var(--pm-ink);
        border-radius: var(--shape-card);
        background: var(--md-surface-container);
        box-shadow: var(--elevation-2);
        transition: border-radius var(--motion-spatial);
      }
      :host([data-variant='outlined']) {
        border-color: var(--md-outline-variant);
        background: transparent;
        box-shadow: none;
      }
      :host([data-variant='paper']) {
        background: var(--md-inverse-surface);
        color: var(--md-inverse-on-surface);
      }
      :host(.interactive:hover),
      :host(.interactive:focus-within) {
        border-radius: var(--shape-card-pressed);
        box-shadow: var(--elevation-3);
      }
    }
  `,
})
export class Card {
  readonly variant = input<CardVariant>('filled');
  /** Muda de forma no hover e no foco interno. Não torna o card clicável. */
  readonly interactive = input(false, { transform: booleanAttribute });
}
