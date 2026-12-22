import { afterNextRender, DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import { type JSAnimation, utils } from 'animejs';

import { Motion } from './motion';
import { springDefault } from './springs';

export type SpringInFrom = 'up' | 'down' | 'left' | 'right' | 'pop';

const OFFSETS: Readonly<Record<SpringInFrom, Readonly<Record<string, [number, number]>>>> = {
  up: { y: [32, 0] },
  down: { y: [-32, 0] },
  left: { x: [-40, 0] },
  right: { x: [40, 0] },
  pop: { scale: [0.8, 1] },
};

/** `<section pmSpringIn="pop" [springInDelay]="120">` entra com mola ao aparecer na tela. */
@Directive({ selector: '[pmSpringIn]' })
export class SpringIn {
  readonly pmSpringIn = input<SpringInFrom, SpringInFrom | ''>('up', {
    transform: (from) => from || 'up',
  });
  /** Atraso em ms. */
  readonly springInDelay = input(0);

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly motion = inject(Motion);
  private animation: JSAnimation | null = null;
  private cancelWait: () => void = () => undefined;

  constructor() {
    afterNextRender(() => {
      if (this.motion.enabled()) {
        this.element.style.opacity = '0';
        this.cancelWait = this.motion.whenVisible(this.element, () => {
          this.enter();
        });
      }
    });
    inject(DestroyRef).onDestroy(() => {
      this.cancelWait();
      this.animation?.cancel();
    });
  }

  private enter(): void {
    // Limpa antes de animar: cleanInlineStyles devolve o estilo inline que encontrou no início.
    this.element.style.opacity = '';
    this.animation = this.motion.play(this.element, {
      ...OFFSETS[this.pmSpringIn()],
      opacity: { from: 0, to: 1, ease: 'outQuad', duration: 180 },
      delay: this.springInDelay(),
      ease: springDefault(),
      onComplete: (animation: JSAnimation) => {
        utils.cleanInlineStyles(animation);
      },
    });
  }
}
