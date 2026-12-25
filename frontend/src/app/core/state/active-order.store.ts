import { isPlatformBrowser } from '@angular/common';
import { computed, DOCUMENT, inject, PLATFORM_ID, Service, signal } from '@angular/core';

import { ApiClient } from '../api/api-client';
import { toApiError } from '../api/api-error';
import { type Decoded, matching, object, oneOf } from '../api/decode';
import { isFinalStatus, type OrderView } from '../api/models';
import { BrowserStorage } from '../platform/browser-storage';
import { MochilaStore } from './mochila.store';
import { type MessageFields, OrderDraftStore } from './order-draft.store';
import { PaymentAttemptStore } from './payment-attempt.store';

export const ACTIVE_ORDER_STORAGE_KEY = 'pokemart.pedido';

const storedDecoder = object({
  version: oneOf(['1']),
  order_id: matching(/^[\da-f-]{36}$/i, 'UUID'),
});

/**
 * Pedido enviado por este navegador e ainda sem desfecho visto. Guarda só o id, para o convidado
 * voltar ao Pix depois de fechar a aba e para a Mochila esvaziar uma vez só, quando ele for pago.
 */
@Service()
export class ActiveOrderStore {
  private readonly storage = inject(BrowserStorage);
  private readonly api = inject(ApiClient);
  private readonly mochila = inject(MochilaStore);
  private readonly draft = inject(OrderDraftStore);
  private readonly attempts = inject(PaymentAttemptStore);
  private readonly idState = signal<string | null>(null);
  /** O recado que foi com o pedido, só em memória. Depois de recarregar, o rascunho já é de outro. */
  private sent: MessageFields | null = null;

  /** Espera a Mochila sair do armazenamento, para não divergir do HTML pré-renderizado. */
  readonly id = computed(() => (this.mochila.restored() ? this.idState() : null));

  constructor() {
    this.readStored();
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      // Um pedido feito em outra aba também conta: sem o aviso, o convidado pagaria de novo nesta.
      inject(DOCUMENT).defaultView?.addEventListener('storage', (event) => {
        if (event.key === ACTIVE_ORDER_STORAGE_KEY || event.key === null) {
          this.sent = null;
          this.readStored();
        }
      });
    }
  }

  /** Copia só o recado: o pedido inteiro leva os dados do pagador e do cartão. */
  track(orderId: string, { immortal_tier, message, nickname }: MessageFields): void {
    const stored: Decoded<typeof storedDecoder> = { version: '1', order_id: orderId };
    this.sent = { immortal_tier, message, nickname };
    this.idState.set(orderId);
    this.storage.write(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(stored));
  }

  /** Pergunta ao servidor pelo pedido guardado. Devolve o pedido se ele acabou de se encerrar. */
  async check(): Promise<OrderView | null> {
    const id = this.id();
    if (id === null) {
      return null;
    }
    try {
      const order = await this.api.getOrder(id);
      return this.settle(order) ? order : null;
    } catch (cause) {
      if (toApiError(cause).kind === 'not-found') {
        this.forget(id);
      }
      return null;
    }
  }

  /**
   * Encerra o acompanhamento de um pedido em estado final. Pago, tira da Mochila só o que ele
   * levou, porque o convidado pode ter posto outra coisa enquanto o Pix não caía. O mesmo vale
   * para o recado. Nos outros casos os dois ficam, e a próxima tentativa ganha chave nova.
   * Devolve se era o pedido ativo.
   */
  settle(order: Pick<OrderView, 'id' | 'status' | 'lines'>): boolean {
    if (this.id() !== order.id || !isFinalStatus(order.status)) {
      return false;
    }
    const { sent } = this;
    this.discard(order.id);
    if (order.status === 'paid') {
      for (const line of order.lines) {
        if (this.mochila.amountOf(line.item_id) === line.amount) {
          this.mochila.remove(line.item_id);
        }
      }
      if (sent) {
        this.draft.clearSent(sent);
      }
    }
    return true;
  }

  forget(orderId: string): void {
    if (this.idState() === orderId) {
      this.idState.set(null);
      this.sent = null;
      this.storage.write(ACTIVE_ORDER_STORAGE_KEY, '');
    }
  }

  /** Além de esquecer, faz o próximo envio, mesmo idêntico, ser um pedido novo. */
  discard(orderId: string): void {
    this.forget(orderId);
    this.attempts.forgetPlaced();
  }

  private readStored(): void {
    this.idState.set(parseStored(this.storage.read(ACTIVE_ORDER_STORAGE_KEY)));
  }
}

function parseStored(text: string | null): string | null {
  if (!text) {
    return null;
  }
  try {
    return storedDecoder(JSON.parse(text), '').order_id;
  } catch {
    return null;
  }
}
