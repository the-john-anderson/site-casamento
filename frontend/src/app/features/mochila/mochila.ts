import { Component, DOCUMENT, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ActiveOrderStore } from '../../core/state/active-order.store';
import { CatalogStore } from '../../core/state/catalog.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { Button, Icon, PixelFrame, Snackbar } from '../../shared';
import { BagLines } from './bag-lines';
import { Checkout } from './checkout';
import { UpsellOffer } from './upsell-offer';

@Component({
  selector: 'app-mochila',
  imports: [BagLines, Button, Checkout, Icon, PixelFrame, RouterLink, UpsellOffer],
  templateUrl: './mochila.html',
  styleUrl: './mochila.css',
  host: { '(document:visibilitychange)': 'recheckOrder()' },
})
export class Mochila {
  protected readonly mochila = inject(MochilaStore);
  protected readonly catalog = inject(CatalogStore);
  protected readonly activeOrder = inject(ActiveOrderStore);
  private readonly document = inject(DOCUMENT);
  /** Pedido que caiu enquanto o convidado estava longe: explica por que a Mochila esvaziou. */
  protected readonly paidOrderId = signal<string | null>(null);

  constructor() {
    const snackbar = inject(Snackbar);
    void this.catalog.load();
    effect(() => {
      if (this.mochila.restored()) {
        untracked(() => void this.checkOrder());
      }
    });
    effect(() => {
      if (this.catalog.status() === 'ready' && this.mochila.restored()) {
        untracked(() => {
          if (this.mochila.dropUnknownItems() > 0) {
            snackbar.show('Um presente saiu da lojinha e foi tirado da sua Mochila.');
          }
        });
      }
    });
  }

  /** O convidado volta do app do banco para esta aba. */
  protected recheckOrder(): void {
    if (this.document.visibilityState === 'visible') {
      void this.checkOrder();
    }
  }

  private async checkOrder(): Promise<void> {
    const order = await this.activeOrder.check();
    if (order?.status === 'paid') {
      this.paidOrderId.set(order.id);
    }
  }
}
