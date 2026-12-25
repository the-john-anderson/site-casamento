import {
  afterNextRender,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';

import { ApiClient } from '../../core/api/api-client';
import { type MuralEntry } from '../../core/api/models';
import { SectionScroller } from '../../core/stage/section-scroller';
import { type Page, PagedList } from '../../core/state/paged-list';
import { Button, Icon, Motion } from '../../shared';
import { MuralCard } from './mural-card';

interface MuralFeed extends Page<MuralEntry> {
  readonly hall: readonly MuralEntry[];
}

const HALL_PREVIEW = 12;
const LONG_MESSAGE = 140;
const TIER_ORDER: Readonly<Record<MuralEntry['tier'], number>> = {
  legendary: 0,
  gold: 1,
  common: 2,
};

@Component({
  selector: 'app-mural',
  imports: [Button, Icon, MuralCard],
  templateUrl: './mural.html',
  styleUrl: './mural.css',
})
export class Mural {
  private readonly api = inject(ApiClient);
  private readonly injector = inject(Injector);
  private readonly motion = inject(Motion);
  private readonly scroller = inject(SectionScroller);
  private readonly end = viewChild<ElementRef<HTMLElement>>('end');

  protected readonly feed = new PagedList<MuralEntry, MuralFeed>(async (before) => {
    const page = await this.api.getMural({ before });
    return { items: page.entries, next: page.next_before, hall: page.hall_of_fame };
  });
  protected readonly wholeHall = signal(false);
  protected readonly announcement = signal('');

  /** Lendários sempre no topo do Hall, preservando a ordem do servidor dentro de cada nível. */
  protected readonly hall = computed(() =>
    [...(this.feed.first()?.hall ?? [])].sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]),
  );
  protected readonly shownHall = computed(() =>
    this.wholeHall() ? this.hall() : this.hall().slice(0, HALL_PREVIEW),
  );
  protected readonly placeholders = [0, 1, 2];

  constructor() {
    afterNextRender(() => {
      void this.refresh();
    });
  }

  /** Busca o mural de novo, mantendo os recados atuais na tela até a resposta chegar. */
  async refresh(): Promise<void> {
    const reloading = this.feed.loaded();
    this.announcement.set('');
    if ((await this.feed.refresh()) && reloading) {
      this.announcement.set('Mural atualizado.');
    }
  }

  protected retry(): Promise<void> {
    return this.feed.failed() === 'more' ? this.loadMore() : this.refresh();
  }

  protected isLong(entry: MuralEntry): boolean {
    return entry.message.length > LONG_MESSAGE;
  }

  protected goToShop(event: MouseEvent): void {
    this.scroller.follow(event, 'lojinha', this.motion.reduced() ? 'instant' : 'smooth');
  }

  protected async loadMore(): Promise<void> {
    this.announcement.set('');
    const added = await this.feed.loadMore();
    if (this.feed.error()) {
      return;
    }
    this.announcement.set(
      added === 1 ? 'Mais 1 recado no mural.' : `Mais ${added} recados no mural.`,
    );
    if (!this.feed.hasMore()) {
      // O botão some no fim da lista: sem isto o foco do teclado voltaria ao topo da página.
      afterNextRender(
        () => {
          this.end()?.nativeElement.focus({ preventScroll: true });
        },
        { injector: this.injector },
      );
    }
  }
}
