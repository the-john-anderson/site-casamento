import { ViewportScroller } from '@angular/common';
import { afterNextRender, Component, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { focusHeading } from '../../core/platform/focus-heading';
import { CatalogStore } from '../../core/state/catalog.store';
import { Mural } from '../mural/mural';
import { PressStart } from '../press-start/press-start';
import { PressStartState } from '../press-start/press-start-state';
import { ScrollWorld } from '../scroll-world/scroll-world';
import { Shop } from '../shop/shop';
import { linkedSection, scrollToSection } from './scroll-to-section';

@Component({
  selector: 'app-home',
  imports: [Mural, PressStart, ScrollWorld, Shop],
  template: `
    <app-press-start />
    <div [attr.inert]="pressStart.blocking() ? '' : null">
      <app-scroll-world />
      <app-shop id="lojinha" />
      <app-mural id="mural" />
    </div>
  `,
  styles: `
    app-shop,
    app-mural {
      display: block;
    }
  `,
})
export class Home {
  protected readonly pressStart = inject(PressStartState);

  constructor() {
    const route = inject(ActivatedRoute).snapshot;
    // Com o Press Start já fechado, o convidado veio de dentro do site e o roteador cuida da rolagem.
    const section = this.pressStart.open() ? linkedSection(route) : null;
    const previousPage = inject(Router).currentNavigation()?.previousNavigation ?? null;
    if (section !== null) {
      this.pressStart.dismiss();
    }
    const scroller = inject(ViewportScroller);
    const catalog = inject(CatalogStore);
    afterNextRender(() => {
      const loaded = catalog.load();
      if (section !== null) {
        void scrollToSection(scroller, section, loaded);
      }
      // O link clicado sumiu com a página anterior e levou o foco junto.
      const shop = document.getElementById('lojinha');
      if (shop && previousPage !== null && route.fragment === 'lojinha') {
        focusHeading(shop);
      }
    });
  }
}
