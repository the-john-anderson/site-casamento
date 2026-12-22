import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { computed, inject, PLATFORM_ID, Service, signal } from '@angular/core';

import { type Decoded, matching, object, oneOf } from '../api/decode';
import { type OrderRequest } from '../api/models';
import { BrowserStorage } from '../platform/browser-storage';
import { randomUuid } from '../platform/uuid';

export const ATTEMPT_STORAGE_KEY = 'pokemart.tentativa';

const storedDecoder = object({
  version: oneOf(['1']),
  key: matching(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/, 'UUID'),
});

/** Um envio de `POST /api/orders`. Devolva-o ao store junto com o desfecho. */
export interface PaymentAttempt {
  readonly key: string;
  /** Chave criada para este envio: nenhum outro pode ter cobrado com ela. */
  readonly fresh: boolean;
  readonly fingerprint: string;
}

/**
 * Impede a cobrança em dobro. A chave é gravada antes do envio e vale para todos os seguintes,
 * mude o que mudar no pedido, até o servidor dizer como a tentativa terminou. Assim um pedido
 * cuja resposta se perdeu é reconhecido (mesmos dados) ou barrado com 409 (outros dados).
 * Só a chave aleatória vai para o localStorage, nunca algo derivado do pedido.
 */
@Service()
export class PaymentAttemptStore {
  private readonly storage = inject(BrowserStorage);
  /** Chave sem desfecho enviada por esta aba. Continua valendo se o localStorage falhar. */
  private readonly ownKey = signal<string | null>(null);
  private readonly storedKey = signal<string | null>(null);
  private placed: Pick<PaymentAttempt, 'key' | 'fingerprint'> | null = null;

  /** Há um envio, desta aba ou de outra, que pode ter sido cobrado sem a gente saber. */
  readonly unresolved = computed(() => (this.ownKey() ?? this.storedKey()) !== null);
  /** O navegador não guardou a chave: recarregar a página perderia a proteção. */
  readonly onlyInMemory = computed(
    () => this.ownKey() !== null && this.storedKey() !== this.ownKey(),
  );

  constructor() {
    this.readStored();
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      inject(DOCUMENT).defaultView?.addEventListener('storage', (event) => {
        if (event.key === ATTEMPT_STORAGE_KEY || event.key === null) {
          this.readStored();
        }
      });
    }
  }

  /** Chame logo antes do envio. */
  begin(order: OrderRequest): PaymentAttempt {
    this.readStored();
    const fingerprint = digest(JSON.stringify(order));
    const known =
      this.ownKey() ??
      this.storedKey() ??
      (this.placed?.fingerprint === fingerprint ? this.placed.key : null);
    const key = known ?? randomUuid();
    this.hold(key);
    return { key, fresh: known === null, fingerprint };
  }

  /** 201: repetir o mesmo corpo nesta aba ainda devolve o mesmo pedido. */
  accepted(attempt: PaymentAttempt): void {
    this.placed = attempt;
    this.release(attempt.key);
  }

  /**
   * 402 ou `not_charged`: o servidor garante que o pedido desta chave não foi cobrado. Encerra
   * também a dúvida de um envio anterior com ela.
   */
  notCharged(attempt: PaymentAttempt): void {
    this.placed = null;
    this.release(attempt.key);
  }

  /**
   * 4xx que o servidor devolve antes de olhar a chave. Vale só para este envio: se um anterior
   * com a mesma chave ficou sem resposta, a dúvida continua.
   */
  refused(attempt: PaymentAttempt): void {
    if (attempt.fresh) {
      this.release(attempt.key);
    }
  }

  /** Sem resposta clara. Regrava, porque outra aba pode ter encerrado a mesma chave no meio. */
  unanswered(attempt: PaymentAttempt): void {
    this.hold(attempt.key);
  }

  /** Só por escolha explícita do convidado, avisado de que a tentativa pode ter sido cobrada. */
  abandon(attempt: PaymentAttempt): void {
    this.release(attempt.key);
    this.placed = null;
  }

  /** O pedido criado chegou ao fim: o mesmo corpo volta a ser um pedido novo. */
  forgetPlaced(): void {
    this.placed = null;
  }

  private hold(key: string): void {
    const stored: Decoded<typeof storedDecoder> = { version: '1', key };
    this.ownKey.set(key);
    this.storage.write(ATTEMPT_STORAGE_KEY, JSON.stringify(stored));
    this.readStored();
  }

  /** Compara antes de apagar: outra aba pode ter uma tentativa diferente em aberto. */
  private release(key: string): void {
    if (this.ownKey() === key) {
      this.ownKey.set(null);
    }
    this.readStored();
    if (this.storedKey() === key) {
      this.storage.write(ATTEMPT_STORAGE_KEY, '');
      this.readStored();
    }
  }

  private readStored(): void {
    this.storedKey.set(parseStored(this.storage.read(ATTEMPT_STORAGE_KEY)));
  }
}

function parseStored(text: string | null): string | null {
  if (!text) {
    return null;
  }
  try {
    return storedDecoder(JSON.parse(text), '').key;
  } catch {
    return null;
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
