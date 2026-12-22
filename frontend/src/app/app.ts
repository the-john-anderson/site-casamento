import { ViewportScroller } from '@angular/common';
import { afterNextRender, Component, type ElementRef, inject, viewChild } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { MutePreference } from './core/audio/mute-preference';
import { MochilaStore } from './core/state/mochila.store';
import { SnackbarRegion } from './shared';
import { TopBar } from './shell/top-bar';

const ANCHOR_OFFSET_PX = 80;

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, SnackbarRegion, TopBar],
  template: `
    <a class="skip" href="#conteudo" (click)="skipToContent($event)">Pular para o conteúdo</a>
    <app-top-bar />
    <main #main id="conteudo" tabindex="-1">
      <router-outlet />
    </main>
    <pm-snackbar-region />
  `,
  styles: `
    .skip {
      position: fixed;
      top: 0.5rem;
      left: 0.5rem;
      z-index: var(--z-skip);
      padding: 0.75rem 1.25rem;
      border: 2px solid var(--pm-ink);
      border-radius: var(--shape-button);
      background: var(--md-inverse-surface);
      color: var(--md-inverse-on-surface);
      font-weight: 600;
    }
    .skip:not(:focus) {
      transform: translateY(-200%);
    }
    main {
      min-height: calc(100dvh - var(--pm-topbar-height));
    }
  `,
})
export class App {
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');

  constructor() {
    const mochila = inject(MochilaStore);
    const mute = inject(MutePreference);
    inject(ViewportScroller).setOffset([0, ANCHOR_OFFSET_PX]);
    // Depois da hidratação, para o HTML pré-renderizado bater com o primeiro render do cliente.
    afterNextRender(() => {
      mochila.restore();
      mute.restore();
    });
  }

  /** Um `#conteudo` puro sairia da rota atual, por causa do `<base href="/">`. */
  protected skipToContent(event: Event): void {
    event.preventDefault();
    this.main().nativeElement.focus();
  }
}
