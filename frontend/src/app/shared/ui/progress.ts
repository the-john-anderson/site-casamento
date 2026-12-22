import { Component, computed, input } from '@angular/core';

/** Barra de HP. Sem `value`, é indeterminada. */
@Component({
  selector: 'pm-progress',
  host: {
    role: 'progressbar',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    '[attr.aria-valuenow]': 'clamped()',
    '[attr.aria-label]': 'label()',
    '[class.indeterminate]': 'value() === null',
  },
  template: `<div
    class="fill"
    [style.transform]="'scaleX(' + (clamped() ?? 40) / 100 + ')'"
  ></div>`,
  styles: `
    @layer components {
      :host {
        display: block;
        height: 1rem;
        overflow: hidden;
        border: 3px solid var(--pm-ink);
        border-radius: var(--shape-xs);
        background: var(--md-surface-container-lowest);
        box-shadow: 0 0 0 2px var(--md-outline-variant);
      }
      .fill {
        height: 100%;
        background: linear-gradient(var(--md-secondary) 50%, #5fb356 50%);
        transform-origin: left;
        transition: transform var(--motion-spatial);
      }
      :host(.indeterminate) .fill {
        animation: slide 1.4s steps(12) infinite;
      }
      @keyframes slide {
        from {
          translate: -40% 0;
        }
        to {
          translate: 100% 0;
        }
      }
    }
  `,
})
export class Progress {
  readonly label = input.required<string>();
  /** 0 a 100, ou `null` para indeterminada. */
  readonly value = input<number | null>(null);
  protected readonly clamped = computed(() => {
    const value = this.value();
    return value === null ? null : Math.round(Math.min(100, Math.max(0, value)));
  });
}
