import { computed, inject, Service, signal } from '@angular/core';

import { type ImmortalTierId, type OrderRequest } from '../api/models';
import { sumCents, ZERO } from '../money/money';
import { randomUuid } from '../platform/uuid';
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
  private attempt: { readonly fingerprint: string; readonly key: string } | null = null;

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

  /**
   * Mesma chave enquanto o corpo for o mesmo (repetir após queda de rede não cobra de novo);
   * corpo diferente ganha chave nova. Guarda só um resumo do corpo, nunca os dados do pagador.
   */
  idempotencyKeyFor(order: OrderRequest): string {
    const fingerprint = digest(JSON.stringify(order));
    if (this.attempt?.fingerprint !== fingerprint) {
      this.attempt = { fingerprint, key: randomUuid() };
    }
    return this.attempt.key;
  }

  /** Depois de `payment-declined`, para a mesma tentativa poder ser cobrada de novo. */
  renewIdempotencyKey(): void {
    this.attempt = null;
  }

  /** Depois do pedido criado: esvazia o rascunho e a Mochila. */
  reset(): void {
    this.nickname.set('');
    this.message.set('');
    this.selectedTier.set('none');
    this.renewIdempotencyKey();
    this.mochila.clear();
  }
}

/** cyrb53 em base 36: resumo curto, só para notar que o corpo mudou. Não sai da memória. */
function digest(text: string): string {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return `${(low >>> 0).toString(36)}-${(high >>> 0).toString(36)}`;
}
