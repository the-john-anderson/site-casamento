import { computed, signal } from '@angular/core';

import { type ApiError, toApiError } from '../api/api-error';

export interface Page<T> {
  readonly items: readonly T[];
  /** Cursor da próxima página, ou `null` no fim. */
  readonly next: string | null;
}

/**
 * Lista paginada por cursor. O que já está na tela continua lá enquanto recarrega ou quando dá erro,
 * e uma resposta atrasada nunca sobrescreve um `refresh()` mais novo.
 */
export class PagedList<T extends { readonly id: string }, P extends Page<T> = Page<T>> {
  private generation = 0;
  private readonly itemsState = signal<readonly T[]>([]);
  private readonly firstState = signal<P | null>(null);
  private readonly nextState = signal<string | null>(null);
  private readonly busyState = signal<'refresh' | 'more' | null>(null);
  private readonly errorState = signal<ApiError | null>(null);
  private readonly failedState = signal<'refresh' | 'more' | null>(null);
  private readonly versionState = signal(0);

  readonly items = this.itemsState.asReadonly();
  /** Última primeira página recebida, com os campos extras que ela trouxer. */
  readonly first = this.firstState.asReadonly();
  readonly error = this.errorState.asReadonly();
  /** Qual operação falhou, para saber o que repetir. */
  readonly failed = this.failedState.asReadonly();
  readonly loaded = computed(() => this.firstState() !== null);
  readonly hasMore = computed(() => this.nextState() !== null);
  readonly refreshing = computed(() => this.busyState() === 'refresh');
  readonly loadingMore = computed(() => this.busyState() === 'more');
  /** Muda a cada `refresh()` que deu certo. */
  readonly version = this.versionState.asReadonly();

  constructor(private readonly fetchPage: (before: string | null) => Promise<P>) {}

  async refresh(): Promise<boolean> {
    const page = await this.run('refresh', null);
    if (page) {
      this.firstState.set(page);
      this.itemsState.set(page.items);
      this.nextState.set(page.next);
      this.versionState.update((version) => version + 1);
    }
    return page !== null;
  }

  /** Devolve quantos itens novos entraram. */
  async loadMore(): Promise<number> {
    const before = this.nextState();
    if (before === null || this.busyState() !== null) {
      return 0;
    }
    const page = await this.run('more', before);
    if (!page) {
      return 0;
    }
    const known = new Set(this.itemsState().map(({ id }) => id));
    const added = page.items.filter(({ id }) => !known.has(id));
    this.itemsState.update((items) => [...items, ...added]);
    this.nextState.set(page.next);
    return added.length;
  }

  /** Repete o que falhou por último. */
  async retry(): Promise<void> {
    await (this.failedState() === 'more' ? this.loadMore() : this.refresh());
  }

  update(id: string, change: (item: T) => T): void {
    this.itemsState.update((items) => items.map((item) => (item.id === id ? change(item) : item)));
  }

  private async run(kind: 'refresh' | 'more', before: string | null): Promise<P | null> {
    const generation = ++this.generation;
    this.busyState.set(kind);
    this.errorState.set(null);
    this.failedState.set(null);
    let page: P | null = null;
    let failure: ApiError | null = null;
    try {
      page = await this.fetchPage(before);
    } catch (cause) {
      failure = toApiError(cause);
    }
    if (generation !== this.generation) {
      return null;
    }
    this.busyState.set(null);
    this.errorState.set(failure);
    this.failedState.set(failure ? kind : null);
    return page;
  }
}
