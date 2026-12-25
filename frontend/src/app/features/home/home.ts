import { afterNextRender, Component, DestroyRef, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { SectionScroller } from '../../core/stage/section-scroller';
import { Stage } from '../../core/stage/stage';
import { CatalogStore } from '../../core/state/catalog.store';
import { Mural } from '../mural/mural';
import { PressStart } from '../press-start/press-start';
import { ScrollWorld } from '../scroll-world/scroll-world';
import { Shop } from '../shop/shop';
import { linkedSection } from './scroll-to-section';

@Component({
  selector: 'app-home',
  imports: [Mural, PressStart, ScrollWorld, Shop],
  template: `
    <app-press-start (passed)="arrive()" />
    <div [attr.inert]="stage.gateOpen() ? '' : null">
      <app-scroll-world id="historia" />
      <app-mural id="mural" />
      <app-shop id="lojinha" />
    </div>
  `,
  styles: `
    /* As seções vão de borda a borda: chegam encostadas no topo, por trás das pílulas. */
    app-scroll-world,
    app-mural,
    app-shop {
      display: block;
      scroll-margin-top: calc(-1 * var(--pm-anchor-gap));
    }
  `,
})
export class Home {
  protected readonly stage = inject(Stage);
  private readonly route = inject(ActivatedRoute);
  private readonly scroller = inject(SectionScroller);

  constructor() {
    const catalog = inject(CatalogStore);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      void catalog.load();
      destroyRef.onDestroy(this.scroller.watch());
    });
  }

  /** Quem chegou por um link direto segue até a seção assim que a página fica livre. */
  protected arrive(): void {
    const section = linkedSection(this.route.snapshot);
    if (section !== null) {
      this.scroller.scrollToAnchor(section);
    }
  }
}
