import { Component, inject, input, output } from '@angular/core';

import { type CatalogItem } from '../../core/api/models';
import { BrlPipe } from '../../core/money/brl.pipe';
import { MochilaStore } from '../../core/state/mochila.store';
import { Button, Card, Icon, Sprite } from '../../shared';
import { OWN_SOUNDS } from '../../core/audio/own-sounds';

@Component({
  selector: 'app-item-card',
  imports: [BrlPipe, Button, Card, Icon, Sprite],
  viewProviders: [OWN_SOUNDS],
  template: `
    <pm-card interactive class="card">
      <div class="shelf">
        <pm-sprite [name]="item().sprite" [size]="128" />
      </div>
      <div class="info">
        <h4>{{ item().name }}</h4>
        <p class="price">{{ item().price | brl }}</p>
        <p class="joke">{{ item().description }}</p>
        <button
          pmButton
          type="button"
          class="cta"
          [variant]="inBag() ? 'tonal' : 'filled'"
          (click)="choose.emit(item())"
        >
          @if (inBag()) {
            <pm-icon name="check" />
            Mudar valor <span class="sr-only">de {{ item().name }}</span>
          } @else {
            Quero dar <span class="sr-only">{{ item().name }}</span>
          }
        </button>
      </div>
    </pm-card>
  `,
  styleUrl: './item-card.css',
})
export class ItemCard {
  readonly item = input.required<CatalogItem>();
  readonly choose = output<CatalogItem>();
  private readonly mochila = inject(MochilaStore);

  protected inBag(): boolean {
    return this.mochila.amountOf(this.item().id) !== null;
  }
}
