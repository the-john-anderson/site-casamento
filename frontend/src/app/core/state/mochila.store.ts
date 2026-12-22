import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { computed, inject, PLATFORM_ID, Service, signal } from '@angular/core';

import { array, type Decoded, integer, matching, object, oneOf } from '../api/decode';
import { type CatalogItem, type OrderLineRequest } from '../api/models';
import { cents, type Cents, isOverkill, percentFromAmount, sumCents } from '../money/money';
import { BrowserStorage } from '../platform/browser-storage';
import { CatalogStore } from './catalog.store';

export interface MochilaLine {
  readonly itemId: string;
  readonly amount: Cents;
}

/** Linha já cruzada com o catálogo, pronta para a tela. */
export interface MochilaEntry extends MochilaLine {
  readonly item: CatalogItem;
  readonly percent: number;
  readonly overkill: boolean;
}

export type PutResult = 'added' | 'updated' | 'full' | 'over-limit';

export const MOCHILA_STORAGE_KEY = 'pokemart.mochila';
const DEFAULT_MAX_LINES = 20;
const MAX_STORED_CENTS = 999_999_999;

const storedDecoder = object({
  version: oneOf(['1']),
  lines: array(
    object({
      item_id: matching(/^[a-z\d-]{1,64}$/, 'id de item'),
      amount_cents: integer(1, MAX_STORED_CENTS),
    }),
  ),
});

/**
 * Presentes escolhidos. Persiste só id e valor no localStorage; recado, apelido e dados do
 * pagador nunca passam por aqui. O estado salvo entra em `restore()`, depois da hidratação.
 */
@Service()
export class MochilaStore {
  private readonly storage = inject(BrowserStorage);
  private readonly catalog = inject(CatalogStore);
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly linesState = signal<readonly MochilaLine[]>([]);
  private readonly restoredState = signal(false);

  readonly lines = this.linesState.asReadonly();
  /** `false` até ler o localStorage: evita piscar "Mochila vazia". */
  readonly restored = this.restoredState.asReadonly();
  readonly count = computed(() => this.linesState().length);
  readonly isEmpty = computed(() => this.count() === 0);
  readonly total = computed(() => sumCents(this.linesState().map((line) => line.amount)));

  /** Só linhas cujo item existe no catálogo carregado. */
  readonly entries = computed<readonly MochilaEntry[]>(() => {
    const items = this.catalog.itemsById();
    return this.linesState().flatMap((line) => {
      const item = items.get(line.itemId);
      return item
        ? {
            ...line,
            item,
            percent: percentFromAmount(item.price, line.amount),
            overkill: isOverkill(item.price, line.amount),
          }
        : [];
    });
  });

  /** Chamado uma vez pelo app shell. */
  restore(): void {
    if (!this.isBrowser || this.restoredState()) {
      return;
    }
    this.readFromStorage();
    this.restoredState.set(true);
    this.window?.addEventListener('storage', (event) => {
      if (event.key === MOCHILA_STORAGE_KEY || event.key === null) {
        this.readFromStorage();
      }
    });
  }

  amountOf(itemId: string): Cents | null {
    return this.linesState().find((line) => line.itemId === itemId)?.amount ?? null;
  }

  /** Coloca o item ou troca o valor dele: cada item aparece uma vez só no pedido. */
  put(itemId: string, amount: Cents): PutResult {
    const lines = this.linesState();
    const exists = lines.some((line) => line.itemId === itemId);
    const limits = this.catalog.catalog()?.limits;
    if (!exists && lines.length >= (limits?.max_lines ?? DEFAULT_MAX_LINES)) {
      return 'full';
    }
    const next = exists
      ? lines.map((line) => (line.itemId === itemId ? { itemId, amount } : line))
      : [...lines, { itemId, amount }];
    const total = next.reduce((sum, line) => sum + line.amount, 0);
    if (total > (limits?.max_order_total ?? MAX_STORED_CENTS)) {
      return 'over-limit';
    }
    this.commit(next);
    return exists ? 'updated' : 'added';
  }

  remove(itemId: string): void {
    this.commit(this.linesState().filter((line) => line.itemId !== itemId));
  }

  clear(): void {
    this.commit([]);
  }

  /** Tira itens que saíram do catálogo. Devolve quantos saíram, para avisar o convidado. */
  dropUnknownItems(): number {
    if (this.catalog.status() !== 'ready') {
      return 0;
    }
    const known = this.linesState().filter((line) => this.catalog.itemsById().has(line.itemId));
    const dropped = this.count() - known.length;
    if (dropped > 0) {
      this.commit(known);
    }
    return dropped;
  }

  toOrderLines(): readonly OrderLineRequest[] {
    return this.linesState().map((line) => ({ item_id: line.itemId, amount: line.amount }));
  }

  private commit(lines: readonly MochilaLine[]): void {
    this.linesState.set(lines);
    const stored: Decoded<typeof storedDecoder> = {
      version: '1',
      lines: lines.map((line) => ({ item_id: line.itemId, amount_cents: line.amount })),
    };
    this.storage.write(MOCHILA_STORAGE_KEY, JSON.stringify(stored));
  }

  private readFromStorage(): void {
    const text = this.storage.read(MOCHILA_STORAGE_KEY);
    this.linesState.set(text === null ? [] : parseStored(text));
  }
}

function parseStored(text: string): readonly MochilaLine[] {
  try {
    const { lines } = storedDecoder(JSON.parse(text), '');
    const unique = new Map(lines.map((line) => [line.item_id, cents(line.amount_cents)]));
    const result = Array.from(unique, ([itemId, amount]) => ({ itemId, amount }));
    sumCents(result.map((line) => line.amount));
    return result.slice(0, DEFAULT_MAX_LINES);
  } catch {
    // Conteúdo adulterado ou de versão antiga: começa com a Mochila vazia.
    return [];
  }
}
