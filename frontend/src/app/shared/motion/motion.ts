import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID, Service, signal } from '@angular/core';
import { animate, type AnimationParams, type JSAnimation, type TargetsParam } from 'animejs';

/**
 * Porta única para o Anime.js: no prerender e com movimento reduzido nada anima.
 * O app é zoneless, então os quadros do Anime.js não passam pelo change detection,
 * desde que os callbacks não escrevam em signals a cada quadro.
 */
@Service()
export class Motion {
  private readonly window = isPlatformBrowser(inject(PLATFORM_ID))
    ? inject(DOCUMENT).defaultView
    : null;
  private readonly reducedState = signal(false);
  /** Acompanha `prefers-reduced-motion`. No prerender é `false`. */
  readonly reduced = this.reducedState.asReadonly();

  constructor() {
    if (typeof this.window?.matchMedia === 'function') {
      const query = this.window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedState.set(query.matches);
      query.addEventListener('change', (event) => {
        this.reducedState.set(event.matches);
      });
    }
  }

  enabled(): boolean {
    return this.window !== null && !this.reducedState();
  }

  /** Anima se puder. Com `null`, garanta que o elemento já está no estado final. */
  play(targets: TargetsParam, params: AnimationParams): JSAnimation | null {
    return this.enabled() ? animate(targets, params) : null;
  }

  /** Chama `run` uma vez quando o elemento aparece na tela. Devolve o cancelamento. */
  whenVisible(element: Element, run: () => void): () => void {
    if (typeof IntersectionObserver === 'undefined') {
      run();
      return () => undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          run();
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }
}
