import { computed, inject, Service, signal } from '@angular/core';

import { type ImmortalTierId, type OrderRequest } from '../api/models';
import { sumCents, ZERO } from '../money/money';
import { CatalogStore } from './catalog.store';
import { MochilaStore } from './mochila.store';

/**
 * Parte pública do pedido em montagem, só em memória. Nome completo, CPF, e-mail e cartão ficam
 * no formulário do checkout e vão direto para `ApiClient.createOrder`: nunca entram aqui.
 */
@Service()
export class OrderDraftStore {
  private readonly catalog = inject(CatalogStore);
  private readonly mochila = inject(MochilaStore);

  readonly nickname = signal('');
  readonly message = signal('');
  readonly selectedTier = signal<ImmortalTierId>('none');

  readonly hasMessage = computed(() => this.message().trim() !== '');
  /** Sem recado não há o que imortalizar: a escolha fica guardada, mas não é cobrada. */
  readonly immortalTier = computed<ImmortalTierId>(() =>
    this.hasMessage() ? this.selectedTier() : 'none',
  );
  readonly immortalTotal = computed(
    () =>
      this.catalog.catalog()?.immortal_tiers.find((tier) => tier.id === this.immortalTier())
        ?.price ?? ZERO,
  );
  readonly total = computed(() => sumCents([this.mochila.total(), this.immortalTotal()]));

  /** Campos do corpo de `POST /api/orders` que não são fiscais. */
  toPublicFields(): Pick<OrderRequest, 'nickname' | 'message' | 'immortal_tier' | 'lines'> {
    return {
      nickname: this.nickname().trim(),
      message: this.hasMessage() ? this.message().trim() : null,
      immortal_tier: this.immortalTier(),
      lines: this.mochila.toOrderLines(),
    };
  }

  /** Depois do pedido pago: o próximo começa em branco. */
  clearMessage(): void {
    this.nickname.set('');
    this.message.set('');
    this.selectedTier.set('none');
  }
}
