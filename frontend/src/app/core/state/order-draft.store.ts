import { computed, inject, Service, signal } from '@angular/core';

import { type ImmortalTierId, type MessageTierId, type OrderRequest } from '../api/models';
import { sumCents, ZERO } from '../money/money';
import { CatalogStore } from './catalog.store';
import { MochilaStore } from './mochila.store';

/** O recado de um pedido, do jeito que vai no envio. */
export type MessageFields = Pick<OrderRequest, 'immortal_tier' | 'message' | 'nickname'>;

/**
 * Parte pública do pedido em montagem, só em memória. Nome completo, CPF, e-mail e cartão ficam
 * no formulário do checkout e vão direto para `ApiClient.createOrder`: nunca entram aqui.
 */
@Service()
export class OrderDraftStore {
  private readonly catalog = inject(CatalogStore);
  private readonly mochila = inject(MochilaStore);

  /** "Deseja deixar um recado no mural dos noivos?" O padrão é não, e não custa nada. */
  readonly wantsMessage = signal(false);
  /** O nível escolhido fica guardado se o convidado desistir do recado e voltar atrás. */
  readonly selectedTier = signal<MessageTierId>('common');
  /** Opcional: sem ele o mural mostra "Anônimo". */
  readonly nickname = signal('');
  readonly message = signal('');

  readonly immortalTier = computed<ImmortalTierId>(() =>
    this.wantsMessage() ? this.selectedTier() : 'none',
  );
  /** O adicional do recado: zero quando o convidado não quer deixar um. */
  readonly immortalTotal = computed(
    () =>
      this.catalog.catalog()?.immortal_tiers.find((tier) => tier.id === this.immortalTier())
        ?.price ?? ZERO,
  );
  readonly total = computed(() => sumCents([this.mochila.total(), this.immortalTotal()]));

  /** Campos do corpo de `POST /api/orders` que o convidado montou. Sem recado, nada dele é enviado. */
  toPublicFields(): MessageFields & Pick<OrderRequest, 'lines'> {
    return { ...this.messageFields(), lines: this.mochila.toOrderLines() };
  }

  messageFields(): MessageFields {
    return {
      immortal_tier: this.immortalTier(),
      message: this.wantsMessage() ? trimmed(this.message()) : null,
      nickname: this.wantsMessage() ? trimmed(this.nickname()) : null,
    };
  }

  /** Depois do pedido pago, o próximo começa em branco, a não ser que já tenha outro recado escrito. */
  clearSent(sent: MessageFields): void {
    const { immortal_tier, message, nickname } = this.messageFields();
    if (
      immortal_tier !== sent.immortal_tier ||
      message !== sent.message ||
      nickname !== sent.nickname
    ) {
      return;
    }
    this.wantsMessage.set(false);
    this.selectedTier.set('common');
    this.nickname.set('');
    this.message.set('');
  }
}

function trimmed(text: string): string | null {
  return text.trim() || null;
}
