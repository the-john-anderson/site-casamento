import { Component, computed, input } from '@angular/core';

import { BRAND_NAMES, type CardBrand } from './br-documents';

/**
 * Nome da bandeira dentro do campo do número. Só texto e uma cor lisa, sem nada dos logotipos, que
 * são marcas registradas. A região existe desde o começo para o leitor de tela anunciar a mudança.
 */
@Component({
  selector: 'app-card-brand-badge',
  host: { role: 'status', 'data-testid': 'card-brand', '[attr.data-brand]': 'brand()' },
  template: `
    @if (name(); as text) {
      <span class="sr-only">Bandeira identificada: </span>
      <span class="chip">{{ text }}</span>
    }
  `,
  styles: `
    :host {
      --brand: #3b3d4f;
      flex: none;
      padding-right: 0.625rem;
    }
    :host(:empty) {
      padding: 0;
    }
    :host([data-brand='visa']) {
      --brand: #23408f;
    }
    :host([data-brand='mastercard']) {
      --brand: #a8391c;
    }
    :host([data-brand='amex']) {
      --brand: #1f6590;
    }
    :host([data-brand='hipercard']) {
      --brand: #9b2230;
    }
    .chip {
      display: block;
      padding: 0.3125rem 0.5rem;
      border-radius: 0.375rem;
      background: var(--brand);
      color: #fff;
      font-size: 0.8125rem;
      font-weight: 700;
      line-height: 1;
    }
  `,
})
export class CardBrandBadge {
  readonly brand = input.required<CardBrand | null>();
  protected readonly name = computed(() => {
    const brand = this.brand();
    return brand === null || brand === 'other' ? null : BRAND_NAMES[brand];
  });
}
