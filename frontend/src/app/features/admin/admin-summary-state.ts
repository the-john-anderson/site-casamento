import { inject, Injectable, signal } from '@angular/core';

import { ApiClient } from '../../core/api/api-client';
import { type ApiError, toApiError } from '../../core/api/api-error';
import { type AdminSummary } from '../../core/api/models';

/** Totais do painel. Vive enquanto o painel está aberto, então trocar de aba não busca de novo. */
@Injectable()
export class AdminSummaryState {
  private readonly api = inject(ApiClient);
  private readonly summaryState = signal<AdminSummary | null>(null);
  private readonly errorState = signal<ApiError | null>(null);
  private readonly loadingState = signal(false);

  readonly summary = this.summaryState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly loading = this.loadingState.asReadonly();

  async load(): Promise<void> {
    this.loadingState.set(true);
    this.errorState.set(null);
    try {
      this.summaryState.set(await this.api.getAdminSummary());
    } catch (cause) {
      this.errorState.set(toApiError(cause));
    } finally {
      this.loadingState.set(false);
    }
  }
}
