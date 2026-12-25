import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID, Service, signal } from '@angular/core';
import { animate, type AnimationParams, type JSAnimation, type TargetsParam } from 'animejs';

import { mediaSignal } from '../../core/platform/media-signal';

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
  readonly reduced = mediaSignal('(prefers-reduced-motion: reduce)');
  private readonly pausedState = signal(false);
  /** O convidado pausou o que se mexe sem parar. O que responde a um gesto continua. */
  readonly paused = this.pausedState.asReadonly();

  enabled(): boolean {
    return this.window !== null && !this.reduced();
  }

  /** Quem anima por CSS olha o `data-still` do <html>. */
  togglePaused(): void {
    this.pausedState.update((paused) => !paused);
    this.window?.document.documentElement.toggleAttribute('data-still', this.pausedState());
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
