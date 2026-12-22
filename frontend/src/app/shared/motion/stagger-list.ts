import { afterRenderEffect, DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import { type JSAnimation, stagger, utils } from 'animejs';

import { Motion } from './motion';
import { springDefault } from './springs';

const STEP_MS = 60;
const MAX_TOTAL_MS = 480;

/**
 * Os filhos diretos entram em cascata quando a lista aparece.
 * `<ul [pmStaggerList]="filtro()">` repete a entrada sempre que o valor muda.
 */
@Directive({ selector: '[pmStaggerList]' })
export class StaggerList {
  readonly pmStaggerList = input<unknown>();

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly motion = inject(Motion);
  private animation: JSAnimation | null = null;
  private cancelWait: () => void = () => undefined;

  constructor() {
    afterRenderEffect(() => {
      this.pmStaggerList();
      this.replay();
    });
    inject(DestroyRef).onDestroy(() => {
      this.cancelWait();
      this.animation?.cancel();
    });
  }

  private replay(): void {
    this.cancelWait();
    this.animation?.revert();
    this.animation = null;
    const children = Array.from(this.element.children) as HTMLElement[];
    if (children.length === 0 || !this.motion.enabled()) {
      return;
    }
    for (const child of children) {
      child.style.opacity = '0';
    }
    this.cancelWait = this.motion.whenVisible(this.element, () => {
      this.enter(children);
    });
  }

  private enter(children: HTMLElement[]): void {
    // Limpa antes de animar: cleanInlineStyles devolve o estilo inline que encontrou no início.
    for (const child of children) {
      child.style.opacity = '';
    }
    this.animation = this.motion.play(children, {
      y: [28, 0],
      opacity: { from: 0, to: 1, ease: 'outQuad', duration: 180 },
      delay: stagger(Math.min(STEP_MS, MAX_TOTAL_MS / children.length)),
      ease: springDefault(),
      onComplete: (animation: JSAnimation) => {
        utils.cleanInlineStyles(animation);
      },
    });
  }
}
