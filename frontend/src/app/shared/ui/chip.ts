import {
  afterNextRender,
  booleanAttribute,
  Component,
  ElementRef,
  inject,
  input,
} from '@angular/core';

import { AudioService } from '../../core/audio/audio-service';
import { PressSpring } from '../motion/press-spring';

/** Chip de escolha: `<button pmChip type="button" [selected]="x" (click)="...">Cota Básica</button>`. */
@Component({
  selector: 'button[pmChip]',
  hostDirectives: [PressSpring],
  host: { '[attr.aria-pressed]': 'selected()' },
  template: `<ng-content />`,
  styles: `
    @layer components {
      :host {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.375rem;
        min-height: var(--pm-touch);
        padding: 0.375rem 0.875rem;
        border: 2px solid var(--md-outline);
        border-radius: var(--shape-chip);
        background: var(--md-surface-container-low);
        color: var(--md-on-surface);
        font-family: var(--font-display);
        font-size: 1rem;
        font-weight: 500;
        line-height: 1.15;
        touch-action: manipulation;
        transition:
          border-radius var(--motion-spatial-fast),
          background-color var(--motion-effects);
      }
      :host(:hover) {
        background: var(--md-surface-container-highest);
      }
      :host([aria-pressed='true']) {
        border-color: var(--pm-ink);
        border-radius: var(--shape-chip-selected);
        background: var(--md-tertiary);
        color: var(--md-on-tertiary);
        box-shadow: var(--elevation-1);
      }
    }
  `,
})
export class Chip {
  readonly selected = input(false, { transform: booleanAttribute });

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const audio = inject(AudioService);
    afterNextRender(() => {
      element.addEventListener('click', () => {
        audio.play('click');
      });
    });
  }
}
