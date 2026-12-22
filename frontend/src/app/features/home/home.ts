import { ViewportScroller } from '@angular/common';
import { afterNextRender, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { CatalogStore } from '../../core/state/catalog.store';
import { Mural } from '../mural/mural';
import { PressStart } from '../press-start/press-start';
import { PressStartState } from '../press-start/press-start-state';
import { ScrollWorld } from '../scroll-world/scroll-world';
import { Shop } from '../shop/shop';
import { scrollToSection } from './scroll-to-section';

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
    const section: unknown = inject(ActivatedRoute).snapshot.data['section'];
    const cameFromLink = typeof section === 'string' && this.pressStart.open();
    if (cameFromLink) {
      this.pressStart.dismiss();
    }
    const scroller = inject(ViewportScroller);
    const catalog = inject(CatalogStore);
    afterNextRender(() => {
      const loaded = catalog.load();
      if (cameFromLink) {
        void scrollToSection(scroller, section, loaded);
      }
    });
  }
}
