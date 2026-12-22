import { Component, computed, inject, input } from '@angular/core';

import { type ImmortalTierId } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { formatBrl } from '../../core/money/money';
import { CatalogStore } from '../../core/state/catalog.store';
import { OrderDraftStore } from '../../core/state/order-draft.store';

interface TierOption {
  readonly id: ImmortalTierId;
  readonly name: string;
  readonly price: string;
  readonly description: string;
}

/** Recado comum ou imortal, cada opção com a prévia do recado de verdade. */
@Component({
  selector: 'app-tier-picker',
  template: `
    <fieldset>
      <legend>Quer que seu recado vire lenda?</legend>
      <div class="options">
        @for (option of options(); track option.id) {
          <label class="option" [attr.data-tier]="option.id">
            <input
              type="radio"
              name="immortal-tier"
              class="sr-only"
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
                <b>{{ nickname().trim() || 'Seu apelido' }}</b>
                <span class="text">{{ message().trim() || 'Seu recado aparece aqui.' }}</span>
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

  protected readonly draft = inject(OrderDraftStore);
  private readonly catalog = inject(CatalogStore);
  private readonly audio = inject(AudioService);

  protected readonly options = computed<readonly TierOption[]>(() => [
    {
      id: 'none',
      name: 'Recado comum',
      price: 'Grátis',
      description: 'Entra no mural com todo o carinho e sem moldura.',
    },
    ...(this.catalog.catalog()?.immortal_tiers ?? []).map((tier) => ({
      id: tier.id,
      name: tier.name,
      price: `+ ${formatBrl(tier.price)}`,
      description: tier.description,
    })),
  ]);

  protected select(id: ImmortalTierId): void {
    this.draft.selectedTier.set(id);
    this.audio.playClick();
  }
}
