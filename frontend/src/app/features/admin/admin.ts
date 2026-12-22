import { Component, inject, signal } from '@angular/core';

import { Chip } from '../../shared';
import { AdminModeration } from './admin-moderation';
import { AdminOrders } from './admin-orders';
import { AdminSummaryView } from './admin-summary';
import { AdminSummaryState } from './admin-summary-state';

const VIEWS = [
  { id: 'summary', label: 'Resumo' },
  { id: 'orders', label: 'Contribuições' },
  { id: 'mural', label: 'Mural' },
] as const;

type ViewId = (typeof VIEWS)[number]['id'];

@Component({
  selector: 'app-admin',
  imports: [AdminModeration, AdminOrders, AdminSummaryView, Chip],
  providers: [AdminSummaryState],
  template: `
    <div class="page py-8 sm:py-12">
      <h1 class="text-headline">Painel dos noivos</h1>
      <p class="mt-1 text-on-surface-variant">
        Aqui os valores aparecem de verdade. Nada disto é público.
      </p>
      <nav class="my-6 flex flex-wrap gap-1.5 sm:gap-2" aria-label="Seções do painel">
        @for (option of views; track option.id) {
          <button
            pmChip
            type="button"
            [selected]="view() === option.id"
            (click)="view.set(option.id)"
          >
            {{ option.label }}
          </button>
        }
      </nav>
      @switch (view()) {
        @case ('summary') {
          <app-admin-summary />
        }
        @case ('orders') {
          <app-admin-orders />
        }
        @case ('mural') {
          <app-admin-moderation />
        }
      }
    </div>
  `,
})
export class Admin {
  protected readonly views = VIEWS;
  protected readonly view = signal<ViewId>('summary');

  constructor() {
    void inject(AdminSummaryState).load();
  }
}
