import { computed, effect, inject, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

import { type Phase, type Section, Stage } from '../stage/stage';
import { AudioService, type MusicScene } from './audio-service';

export interface StageSnapshot {
  readonly gateOpen: boolean;
  readonly section: Section | null;
  readonly phase: Phase;
}

/** Remove query, fragmento e barra final excedente para classificar a rota. */
function cleanPath(url: string): string {
  const withoutHash = url.split('#')[0] ?? '/';
  const withoutQuery = withoutHash.split('?')[0] ?? '/';
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

/**
 * Traduz a rota atual e o estado do `Stage` na cena musical correspondente.
 * - Página inicial (`/`, `/lojinha`, `/mural`): gate aberto → `title`; história → `phase-N`;
 *   mural ou lojinha → `shop`.
 * - Mochila, pedido, páginas legais, admin e página não encontrada → `checkout`.
 */
export function resolveScene(url: string, state: StageSnapshot): MusicScene {
  const path = cleanPath(url);
  const isHomeRoute = path === '/' || path === '/lojinha' || path === '/mural';
  if (!isHomeRoute) {
    return 'checkout';
  }
  if (state.gateOpen) {
    return 'title';
  }
  if (state.section === 'mural' || state.section === 'lojinha') {
    return 'shop';
  }
  if (state.section === 'historia') {
    return `phase-${state.phase}`;
  }
  // Antes do primeiro IntersectionObserver em `/lojinha` ou `/mural`, já assume a cena da loja.
  if (path === '/lojinha' || path === '/mural') {
    return 'shop';
  }
  return `phase-${state.phase}`;
}

/**
 * Escolhe o momento da trilha conforme o lugar do convidado: lê `Stage` (tela PRESS START, seção e
 * fase da história) e a rota, e chama `AudioService.setScene`. O app shell cria um só, e só ele
 * troca a cena musical.
 */
@Service()
export class MusicDirector {
  private readonly router = inject(Router);
  private readonly stage = inject(Stage);
  private readonly audio = inject(AudioService);
  private readonly url = signal(this.router.url);

  readonly scene = computed<MusicScene>(() =>
    resolveScene(this.url(), {
      gateOpen: this.stage.gateOpen(),
      section: this.stage.section(),
      phase: this.stage.phase(),
    }),
  );

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.url.set(event.urlAfterRedirects);
      });

    effect(() => {
      this.audio.setScene(this.scene());
    });
  }
}
