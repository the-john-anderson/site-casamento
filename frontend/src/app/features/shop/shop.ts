import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { type CatalogItem } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { SectionScroller } from '../../core/stage/section-scroller';
import { CatalogStore } from '../../core/state/catalog.store';
import { Button, Icon, Motion, PixelFrame, PressSpring, Snackbar, SpringIn } from '../../shared';
import { Couple } from '../../shared/ui/couple';
import { BrokeDialog } from './broke-dialog';
import { cheapestItems } from './cheapest';
import { ItemCard } from './item-card';
import { ItemDialog, type ItemPlaced } from './item-dialog';

const DEFAULT_MAX_INSTALLMENTS = 21;

@Component({
  selector: 'app-shop',
  imports: [
    BrokeDialog,
    Button,
    Couple,
    Icon,
    ItemCard,
    ItemDialog,
    PixelFrame,
    PressSpring,
    SpringIn,
  ],
  templateUrl: './shop.html',
  styleUrl: './shop.css',
})
export class Shop {
  protected readonly store = inject(CatalogStore);
  protected readonly selected = signal<CatalogItem | null>(null);
  protected readonly choosing = signal(false);
  protected readonly brokeOpen = signal(false);

  protected readonly maxInstallments = computed(
    () => this.store.catalog()?.payment.max_installments ?? DEFAULT_MAX_INSTALLMENTS,
  );
  protected readonly hasCheapest = computed(() => cheapestItems(this.store.catalog()).length > 0);

  private readonly audio = inject(AudioService);
  private readonly motion = inject(Motion);
  private readonly scroller = inject(SectionScroller);
  private readonly snackbar = inject(Snackbar);
  private readonly router = inject(Router);

  constructor() {
    // "Ver Mochila" não faz sentido depois que o convidado já saiu da lojinha.
    inject(DestroyRef).onDestroy(() => {
      this.snackbar.dismiss();
    });
  }

  protected choose(item: CatalogItem): void {
    this.audio.play('inspect');
    this.selected.set(item);
    this.choosing.set(true);
  }

  protected openBroke(): void {
    this.audio.play('broke');
    this.brokeOpen.set(true);
  }

  /** No celular a fila rola para o lado: pelo teclado, o corredor da vez aparece inteiro. */
  protected showAisle({ target }: FocusEvent): void {
    if (target instanceof HTMLElement && target.matches(':focus-visible')) {
      target.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    }
  }

  protected jumpToCategory(event: MouseEvent, categoryId: string): void {
    this.audio.play('click');
    const behavior = this.motion.reduced() ? 'instant' : 'smooth';
    this.scroller.follow(event, `secao-${categoryId}`, behavior);
  }

  protected onPlaced({ updated }: ItemPlaced): void {
    this.snackbar.show(updated ? 'Valor atualizado!' : 'Foi para a Mochila!', {
      tone: 'success',
      action: { label: 'Ver Mochila', run: () => void this.router.navigateByUrl('/mochila') },
    });
  }
}
