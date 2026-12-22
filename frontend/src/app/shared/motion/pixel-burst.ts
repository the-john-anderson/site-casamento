import { Component, DestroyRef, ElementRef, inject } from '@angular/core';
import { type JSAnimation, utils } from 'animejs';

import { Motion } from './motion';

const COLORS = [
  'var(--md-primary)',
  'var(--md-tertiary)',
  'var(--md-secondary)',
  'var(--md-inverse-surface)',
  'var(--pm-sky-3)',
];

/**
 * Chuva de pixels para comemorar: `<pm-pixel-burst #burst />` dentro de um pai `position: relative`
 * e `burst.fire(24)`. Decorativa: com movimento reduzido não acontece nada.
 */
@Component({
  selector: 'pm-pixel-burst',
  host: { 'aria-hidden': 'true' },
  template: '',
  styles: `
    :host {
      position: absolute;
      inset: 50% auto auto 50%;
      z-index: 1;
      width: 0;
      height: 0;
      pointer-events: none;
    }
  `,
})
export class PixelBurst {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly motion = inject(Motion);
  private readonly running = new Set<JSAnimation>();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      for (const animation of this.running) {
        animation.cancel();
      }
    });
  }

  fire(count = 20, spread = 150): void {
    if (!this.motion.enabled()) {
      return;
    }
    const pieces = Array.from({ length: count }, (_, index) => this.createPiece(index));
    this.host.append(...pieces);
    const animation = this.motion.play(pieces, {
      x: () => utils.random(-spread, spread),
      y: [
        { to: () => utils.random(-spread, -spread * 0.3), duration: 380, ease: 'outQuad' },
        { to: () => utils.random(spread * 0.5, spread * 1.2), duration: 720, ease: 'inQuad' },
      ],
      rotate: () => utils.random(-2, 2) * 90,
      opacity: [
        { to: 1, duration: 800 },
        { to: 0, duration: 300 },
      ],
      duration: 1100,
      ease: 'outQuad',
      onComplete: (done: JSAnimation) => {
        this.running.delete(done);
        for (const piece of pieces) {
          piece.remove();
        }
      },
    });
    if (animation) {
      this.running.add(animation);
    }
  }

  private createPiece(index: number): HTMLElement {
    const piece = this.host.ownerDocument.createElement('i');
    const size = `${8 + (index % 3) * 4}px`;
    Object.assign(piece.style, {
      position: 'absolute',
      width: size,
      height: size,
      border: '2px solid var(--pm-ink)',
      background: COLORS[index % COLORS.length] ?? '',
    });
    return piece;
  }
}
