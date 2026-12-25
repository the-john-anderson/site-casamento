import { Component, computed, inject, input, output } from '@angular/core';

import { BrlPipe } from '../../core/money/brl.pipe';
import { CatalogStore } from '../../core/state/catalog.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { OrderDraftStore } from '../../core/state/order-draft.store';
import { Button } from '../../shared';

/** Cupom com o que está na Mochila, o adicional do recado e o total. */
@Component({
  selector: 'app-bag-summary',
  imports: [BrlPipe, Button],
  template: `
    <aside aria-labelledby="summary-title">
      <h2 id="summary-title">Resumo da Mochila</h2>
      <dl>
        @for (entry of mochila.entries(); track entry.itemId) {
          <div>
            <dt>{{ entry.item.name }}</dt>
            <dd>{{ entry.amount | brl }}</dd>
          </div>
        }
        <div>
          <dt>{{ messageName() }}</dt>
          <dd>{{ draft.immortalTotal() | brl }}</dd>
        </div>
        <div class="total">
          <dt>Total</dt>
          <dd data-testid="total">{{ draft.total() | brl }}</dd>
        </div>
      </dl>
      <p class="problem" role="status">{{ problem() }}</p>
      <button pmButton type="button" variant="tonal" (click)="proceed.emit()">
        Ir para o pagamento
      </button>
      <p class="fine">Frete grátis: aqui tudo é simbólico, menos o carinho.</p>
    </aside>
  `,
  styleUrl: './bag-summary.css',
})
export class BagSummary {
  /** Por que o total de agora não pode ser pago (piso ou teto). */
  readonly problem = input.required<string | null>();
  readonly proceed = output();

  protected readonly mochila = inject(MochilaStore);
  protected readonly draft = inject(OrderDraftStore);
  private readonly catalog = inject(CatalogStore);
  protected readonly messageName = computed(
    () =>
      this.catalog.catalog()?.immortal_tiers.find(({ id }) => id === this.draft.immortalTier())
        ?.name ?? 'Sem recado no mural',
  );
}
