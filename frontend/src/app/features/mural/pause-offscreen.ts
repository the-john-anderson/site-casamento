import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

/**
 * Marca `data-onscreen` só enquanto o elemento está na tela, para o CSS rodar a animação apenas aí.
 * Sem IntersectionObserver a animação fica parada.
 */
@Directive({ selector: '[pmPauseOffscreen]' })
export class PauseOffscreen {
  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let observer: IntersectionObserver | null = null;
    afterNextRender(() => {
      if (typeof IntersectionObserver === 'undefined') {
        return;
      }
      observer = new IntersectionObserver((entries) => {
        element.toggleAttribute('data-onscreen', entries.at(-1)?.isIntersecting ?? false);
      });
      observer.observe(element);
    });
    inject(DestroyRef).onDestroy(() => {
      observer?.disconnect();
    });
  }
}
