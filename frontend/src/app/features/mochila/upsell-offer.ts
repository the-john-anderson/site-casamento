import { Component, computed, inject, Service, signal } from '@angular/core';

import { type CatalogItem } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { OWN_SOUNDS } from '../../core/audio/own-sounds';
import { BrlPipe } from '../../core/money/brl.pipe';
import { CatalogStore } from '../../core/state/catalog.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { Button, SpringIn, Sprite } from '../../shared';
import { BagFocus } from './bag-focus';

/** A oferta aparece uma vez por visita: aceita ou recusada, não volta. */
@Service()
export class UpsellState {
  private readonly catalog = inject(CatalogStore);
  private readonly mochila = inject(MochilaStore);
  private readonly answered = signal(false);

  /** O item de upsell mais barato que ainda não está na Mochila. */
  readonly offer = computed<CatalogItem | null>(() => {
    if (this.answered() || this.mochila.isEmpty()) {
      return null;
    }
    const inBag = new Set(this.mochila.lines().map((line) => line.itemId));
    return this.catalog
      .upsells()
      .filter((item) => !inBag.has(item.id))
      .reduce<CatalogItem | null>(
        (cheapest, item) => (cheapest === null || item.price < cheapest.price ? item : cheapest),
        null,
      );
  });

  accept(item: CatalogItem): boolean {
    const result = this.mochila.put(item.id, item.price);
    this.answered.set(true);
    return result === 'added';
  }

  refuse(): void {
    this.answered.set(true);
  }
}

@Component({
  selector: 'app-upsell-offer',
  imports: [BrlPipe, Button, SpringIn, Sprite],
  viewProviders: [OWN_SOUNDS],
  template: `
    @if (upsell.offer(); as item) {
      <aside pmSpringIn aria-labelledby="upsell-title" data-testid="upsell">
        <pm-sprite [name]="item.sprite" [size]="64" />
        <div class="pitch">
          <h2 id="upsell-title">Já que você está no caixa...</h2>
          <p>
            <strong>{{ item.name }}</strong>. {{ item.description }}
          </p>
        </div>
        <div class="answers">
          <button pmButton type="button" variant="tonal" (click)="accept(item)">
            Levar por <span class="font-body font-bold">{{ item.price | brl }}</span>
          </button>
          <button pmButton type="button" variant="outlined" (click)="refuse()">Hoje não</button>
        </div>
      </aside>
    }
  `,
  styles: `
    aside {
      display: grid;
      grid-template-columns: 4rem minmax(0, 1fr);
      align-items: center;
      gap: 0.75rem 1rem;
      margin-top: 1.25rem;
      padding: 1rem;
      border: 3px dashed var(--md-secondary);
      border-radius: 0.5rem 1.75rem 0.5rem 1.75rem;
    }
    h2 {
      color: var(--md-secondary);
      font-size: 1.125rem;
    }
    .answers {
      display: flex;
      flex-wrap: wrap;
      grid-column: 1 / -1;
      gap: 0.5rem;
    }
    @media (width >= 40rem) {
      aside {
        grid-template-columns: 4rem minmax(0, 1fr) auto;
      }
      .answers {
        flex-direction: column;
        grid-column: auto;
      }
    }
  `,
})
export class UpsellOffer {
  protected readonly upsell = inject(UpsellState);
  private readonly audio = inject(AudioService);
  private readonly focus = inject(BagFocus);

  protected accept(item: CatalogItem): void {
    if (this.upsell.accept(item)) {
      this.audio.play('add-to-bag');
    }
    this.focus.toTitle();
  }

  protected refuse(): void {
    this.audio.play('back');
    this.upsell.refuse();
    this.focus.toTitle();
  }
}
