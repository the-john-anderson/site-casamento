import { Component, inject, signal } from '@angular/core';

import { ApiClient } from '../../core/api/api-client';
import { type ApiError, toApiError } from '../../core/api/api-error';
import { type AdminMuralEntry } from '../../core/api/models';
import { FullDatePipe } from '../../core/dates/dates';
import { PagedList } from '../../core/state/paged-list';
import { Button, Dialog, Icon } from '../../shared';
import { AdminProblem } from './admin-problem';

@Component({
  selector: 'app-admin-moderation',
  imports: [AdminProblem, Button, Dialog, FullDatePipe, Icon],
  templateUrl: './admin-moderation.html',
  styleUrl: './admin-moderation.css',
})
export class AdminModeration {
  private readonly api = inject(ApiClient);
  protected readonly feed = new PagedList<AdminMuralEntry>(async (before) => {
    const page = await this.api.getAdminMural({ before, limit: 25 });
    return { items: page.entries, next: page.next_before };
  });
  /** Recado à espera de confirmação. Continua preenchido enquanto o diálogo fecha. */
  protected readonly candidate = signal<AdminMuralEntry | null>(null);
  protected readonly confirming = signal(false);
  protected readonly saving = signal<ReadonlySet<string>>(new Set());
  protected readonly failure = signal<{ readonly id: string; readonly error: ApiError } | null>(
    null,
  );
  protected readonly announcement = signal('');

  constructor() {
    void this.feed.refresh();
  }

  protected toggle(entry: AdminMuralEntry): void {
    if (entry.hidden) {
      void this.save(entry, false);
    } else {
      this.candidate.set(entry);
      this.confirming.set(true);
    }
  }

  protected confirmHide(): void {
    const entry = this.candidate();
    this.confirming.set(false);
    if (entry) {
      void this.save(entry, true);
    }
  }

  /** Muda a tela na hora e desfaz se o servidor recusar. */
  private async save(entry: AdminMuralEntry, hidden: boolean): Promise<void> {
    const { id, nickname } = entry;
    if (this.saving().has(id)) {
      return;
    }
    this.saving.update((ids) => new Set(ids).add(id));
    this.failure.set(null);
    this.announcement.set('');
    this.feed.update(id, (current) => ({ ...current, hidden }));
    try {
      const saved = await this.api.setMuralHidden(id, hidden);
      this.feed.update(id, () => saved);
      this.announcement.set(
        hidden
          ? `Recado de ${nickname} oculto do mural.`
          : `Recado de ${nickname} de volta ao mural.`,
      );
    } catch (cause) {
      this.feed.update(id, (current) => ({ ...current, hidden: !hidden }));
      this.failure.set({ id, error: toApiError(cause) });
    } finally {
      this.saving.update((ids) => new Set([...ids].filter((other) => other !== id)));
    }
  }
}
