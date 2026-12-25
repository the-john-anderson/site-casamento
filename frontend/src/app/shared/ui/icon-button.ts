import { afterNextRender, Component, ElementRef, inject, input } from '@angular/core';

import { AudioService } from '../../core/audio/audio-service';
import { PressSpring } from '../motion/press-spring';
import { Icon } from './icon';
import { type IconName } from './icon-paths';

/**
 * Botão só de ícone, 44px. O conteúdo é o nome acessível e fica só para leitores de tela:
 * `<button pmIconButton type="button" icon="close">Fechar</button>`
 */
@Component({
  selector: 'button[pmIconButton], a[pmIconButton]',
  imports: [Icon],
  hostDirectives: [PressSpring],
  host: {
    '[attr.data-variant]': 'variant()',
  },
  template: `<pm-icon [name]="icon()" /><span class="sr-only"><ng-content /></span>`,
  styles: `
    @layer components {
      :host {
        position: relative;
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--pm-touch);
        height: var(--pm-touch);
        border: 2px solid transparent;
        border-radius: var(--shape-chip);
        color: var(--md-on-surface);
        touch-action: manipulation;
        transition:
          border-radius var(--motion-spatial-fast),
          background-color var(--motion-effects);
      }
      :host([data-variant='tonal']) {
        border-color: var(--pm-ink);
        background: var(--md-surface-container-highest);
        box-shadow: var(--elevation-1);
      }
      :host(:hover) {
        background: var(--md-surface-bright);
      }
      :host(:active) {
        border-radius: var(--shape-full);
      }
      :host(:disabled) {
        opacity: 0.5;
        cursor: not-allowed;
      }
    }
  `,
})
export class IconButton {
  readonly icon = input.required<IconName>();
  readonly variant = input<'standard' | 'tonal'>('standard');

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
