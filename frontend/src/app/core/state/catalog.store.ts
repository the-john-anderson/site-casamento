import { isPlatformBrowser } from '@angular/common';
import { computed, inject, PLATFORM_ID, Service, signal } from '@angular/core';

import { ApiClient } from '../api/api-client';
import { type ApiError, toApiError } from '../api/api-error';
import { type Catalog, type CatalogItem, type Category } from '../api/models';

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface CatalogSection {
  readonly category: Category;
  readonly items: readonly CatalogItem[];
}

@Service()
export class CatalogStore {
  private readonly api = inject(ApiClient);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly catalogState = signal<Catalog | null>(null);
  private readonly statusState = signal<LoadStatus>('idle');
  private readonly errorState = signal<ApiError | null>(null);
  private pending: Promise<void> | null = null;

  readonly catalog = this.catalogState.asReadonly();
  readonly status = this.statusState.asReadonly();
  readonly error = this.errorState.asReadonly();

  readonly items = computed(() => this.catalogState()?.items ?? []);
  readonly itemsById = computed<ReadonlyMap<string, CatalogItem>>(
    () => new Map(this.items().map((item) => [item.id, item])),
  );
  /** Categorias na ordem do catálogo, só as que têm item. */
  readonly sections = computed<readonly CatalogSection[]>(() =>
    (this.catalogState()?.categories ?? [])
      .map((category) => ({
        category,
        items: this.items().filter((item) => item.category_id === category.id),
      }))
      .filter((section) => section.items.length > 0),
  );
  readonly upsells = computed(() => this.items().filter((item) => item.upsell));
  readonly sandbox = computed(() => this.catalogState()?.payment.sandbox ?? false);

  /** Carrega uma vez; chamadas repetidas reaproveitam o resultado. Não faz nada no prerender. */
  load(): Promise<void> {
    if (!this.isBrowser || this.statusState() === 'ready') {
      return Promise.resolve();
    }
    this.pending ??= this.fetch().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  private async fetch(): Promise<void> {
    this.statusState.set('loading');
    this.errorState.set(null);
    try {
      this.catalogState.set(await this.api.getCatalog());
      this.statusState.set('ready');
    } catch (error) {
      this.errorState.set(toApiError(error));
      this.statusState.set('error');
    }
  }
}
