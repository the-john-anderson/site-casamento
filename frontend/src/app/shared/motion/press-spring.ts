import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';
import { type JSAnimation } from 'animejs';

import { Motion } from './motion';
import { springFast } from './springs';

/** Afunda ao pressionar e volta com mola. Já embutido em botões e chips. */
@Directive({ selector: '[pmPressSpring]' })
export class PressSpring {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly motion = inject(Motion);
  private animation: JSAnimation | null = null;
  private pressed = false;

  constructor() {
    const listeners = new AbortController();
    afterNextRender(() => {
      // Listeners nativos: um host listener agendaria change detection a cada toque.
      const options = { passive: true, signal: listeners.signal };
      this.element.addEventListener(
        'pointerdown',
        () => {
          this.press();
        },
        options,
      );
      for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
        this.element.addEventListener(
          type,
          () => {
            this.release();
          },
          options,
        );
      }
    });
    inject(DestroyRef).onDestroy(() => {
      listeners.abort();
      this.animation?.cancel();
    });
  }

  private press(): void {
    this.pressed = true;
    this.animation = this.motion.play(this.element, {
      scale: 0.94,
      duration: 90,
      ease: 'outQuad',
    });
  }

  private release(): void {
    if (this.pressed) {
      this.pressed = false;
      this.animation = this.motion.play(this.element, { scale: 1, ease: springFast() });
    }
  }
}
