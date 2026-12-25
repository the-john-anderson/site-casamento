import { Component, computed, inject, input, output } from '@angular/core';

import { type MessageTierId } from '../../core/api/models';
import { formatBrl } from '../../core/money/money';
import { CatalogStore } from '../../core/state/catalog.store';
import { OrderDraftStore } from '../../core/state/order-draft.store';

interface TierOption {
  readonly id: MessageTierId;
  readonly name: string;
  readonly price: string;
  readonly description: string;
}

/** Os níveis de recado, com nome, preço e descrição do catálogo e a prévia do que vai para o mural. */
@Component({
  selector: 'app-tier-picker',
  template: `
    <fieldset>
      <legend>Escolha o destaque do seu recado</legend>
      <div class="options">
        @for (option of options(); track option.id) {
          <label class="option" [attr.data-tier]="option.id">
            <input
              type="radio"
              name="immortal-tier"
              [value]="option.id"
              [checked]="draft.selectedTier() === option.id"
              (change)="select(option.id)"
            />
            <span class="head">
              <span class="name">{{ option.name }}</span>
              <span class="price">{{ option.price }}</span>
            </span>
            <span class="note" aria-hidden="true">
              <span class="sheet">
                <b>{{ nickname().trim() || 'Anônimo' }}</b>
                <span class="text">{{
                  message().trim() || 'O que você escrever aparece aqui.'
                }}</span>
              </span>
            </span>
            <span class="about">{{ option.description }}</span>
          </label>
        }
      </div>
    </fieldset>
  `,
  styleUrl: './tier-picker.css',
})
export class TierPicker {
  readonly nickname = input.required<string>();
  readonly message = input.required<string>();
  readonly picked = output<MessageTierId>();

  protected readonly draft = inject(OrderDraftStore);
  private readonly catalog = inject(CatalogStore);

  protected readonly options = computed<readonly TierOption[]>(() =>
    (this.catalog.catalog()?.immortal_tiers ?? []).map((tier) => ({
      id: tier.id,
      name: tier.name,
      price: `+ ${formatBrl(tier.price)}`,
      description: tier.description,
    })),
  );

  protected select(id: MessageTierId): void {
    this.draft.selectedTier.set(id);
    this.picked.emit(id);
  }
}
