import { Location } from '@angular/common';
import {
  afterNextRender,
  Component,
  DOCUMENT,
  type ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

import { AudioPreference } from './core/audio/audio-preference';
import { MusicDirector } from './core/audio/music-director';
import { Stage } from './core/stage/stage';
import { MochilaStore } from './core/state/mochila.store';
import { SnackbarRegion } from './shared';
import { Footer } from './shell/footer';
import { Pills, type Place } from './shell/pills';

const PLACES: ReadonlyMap<string, Place> = new Map([
  ['', 'home'],
  ['/', 'home'],
  ['/lojinha', 'home'],
  ['/mural', 'home'],
  ['/mochila', 'bag'],
]);

function placeOf(url: string): Place {
  return PLACES.get(url.replace(/[?#].*$/, '')) ?? 'page';
}

@Component({
  selector: 'app-root',
  imports: [Footer, Pills, RouterOutlet, SnackbarRegion],
  template: `
    <a
      class="skip"
      href="#conteudo"
      [hidden]="stage.gateOpen()"
      [attr.inert]="stage.gateOpen() ? '' : null"
      (click)="skipToContent($event)"
      >Pular para o conteúdo</a
    >
    <app-pills
      [place]="place()"
      [hidden]="stage.gateOpen()"
      [attr.inert]="stage.gateOpen() ? '' : null"
    />
    <main #main id="conteudo" tabindex="-1">
      <router-outlet />
    </main>
    <app-footer [hidden]="stage.gateOpen()" [attr.inert]="stage.gateOpen() ? '' : null" />
    <pm-snackbar-region [hidden]="stage.gateOpen()" [attr.inert]="stage.gateOpen() ? '' : null" />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100dvh;
    }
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
      flex: 1;
    }
  `,
})
export class App {
  protected readonly stage = inject(Stage);
  /** Lido do endereço, e não do roteador, para o primeiro render bater com o HTML do servidor. */
  protected readonly place = signal(placeOf(inject(Location).path()));
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  private readonly document = inject(DOCUMENT);

  constructor() {
    const mochila = inject(MochilaStore);
    const audio = inject(AudioPreference);
    const injector = inject(Injector);
    inject(MusicDirector);
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(({ id, urlAfterRedirects }) => {
        this.place.set(placeOf(urlAfterRedirects));
        // A primeira navegação é o próprio carregamento: ali o foco fica com o navegador.
        if (id > 1) {
          afterNextRender(
            () => {
              this.rescueFocus();
            },
            { injector },
          );
        }
      });
    // Depois da hidratação, para o HTML pré-renderizado bater com o primeiro render do cliente.
    afterNextRender(() => {
      mochila.restore();
      audio.restore();
    });
  }

  /** Um `#conteudo` puro sairia da rota atual, por causa do `<base href="/">`. */
  protected skipToContent(event: Event): void {
    event.preventDefault();
    this.main().nativeElement.focus();
  }

  /** O link clicado some com a página anterior: sem isto o teclado recomeçaria do topo do site. */
  private rescueFocus(): void {
    const { activeElement, body } = this.document;
    if (activeElement === null || activeElement === body) {
      this.main().nativeElement.focus({ preventScroll: true });
    }
  }
}
