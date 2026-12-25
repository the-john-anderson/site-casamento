import {
  afterNextRender,
  booleanAttribute,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
} from '@angular/core';

import { AudioService } from '../../core/audio/audio-service';
import { PressSpring } from '../motion/press-spring';

export type ButtonVariant = 'filled' | 'tonal' | 'outlined' | 'danger';
export type ButtonSize = 'md' | 'lg';

/**
 * `<button pmButton type="button" variant="filled" [loading]="sending()">Pagar</button>`
 * Em `loading` o botão segue focável e anunciado, mas ignora cliques (inclusive submit).
 */
@Component({
  selector: 'button[pmButton], a[pmButton]',
  hostDirectives: [PressSpring],
  host: {
    '[attr.data-variant]': 'variant()',
    '[attr.data-size]': 'size()',
    '[attr.aria-busy]': 'loading() || null',
    '[attr.aria-disabled]': 'loading() || null',
  },
  template: `
    @if (loading()) {
      <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="sr-only">Carregando:</span>
    }
    <span class="label" [class.is-loading]="loading()"><ng-content /></span>
  `,
  styleUrl: './button.css',
})
export class Button {
  readonly variant = input<ButtonVariant>('filled');
  readonly size = input<ButtonSize>('md');
  readonly loading = input(false, { transform: booleanAttribute });

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const audio = inject(AudioService);
    const listeners = new AbortController();
    afterNextRender(() => {
      // Captura nativa: o Angular agrupa host listeners com o (click) do template,
      // e aí stopImmediatePropagation não seguraria o handler de quem usa o botão.
      element.addEventListener(
        'click',
        (event) => {
          if (this.loading()) {
            event.preventDefault();
            event.stopImmediatePropagation();
          } else {
            audio.play('click');
          }
        },
        { capture: true, signal: listeners.signal },
      );
    });
    inject(DestroyRef).onDestroy(() => {
      listeners.abort();
    });
  }
}
