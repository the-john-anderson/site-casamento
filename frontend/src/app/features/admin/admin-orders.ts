import { Component, inject, signal } from '@angular/core';

import { ApiClient } from '../../core/api/api-client';
import { type AdminOrder, type ImmortalTierId, type OrderStatus } from '../../core/api/models';
import { FullDatePipe } from '../../core/dates/dates';
import { BrlPipe } from '../../core/money/brl.pipe';
import { PagedList } from '../../core/state/paged-list';
import { Button, Icon } from '../../shared';
import { AdminProblem } from './admin-problem';

const STATUS_LABELS: Readonly<Record<OrderStatus, string>> = {
  pending: 'Aguardando',
  paid: 'Pago',
  declined: 'Recusado',
  expired: 'Expirado',
  refunded: 'Estornado',
};
const TIER_LABELS: Readonly<Record<ImmortalTierId, string>> = {
  none: 'Recado comum',
  gold: 'Recado Imortal Dourado',
  legendary: 'Modo Lendário',
};
const percentFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

@Component({
  selector: 'app-admin-orders',
  imports: [AdminProblem, BrlPipe, Button, FullDatePipe, Icon],
  templateUrl: './admin-orders.html',
  styleUrl: './admin-orders.css',
})
export class AdminOrders {
  private readonly api = inject(ApiClient);
  protected readonly orders = new PagedList<AdminOrder>(async (before) => {
    const page = await this.api.getAdminOrders({ before, limit: 25 });
    return { items: page.orders, next: page.next_before };
  });
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly tierLabels = TIER_LABELS;

  constructor() {
    void this.orders.refresh();
  }

  protected toggle(id: string): void {
    this.expanded.update((current) => {
      const next = new Set(current);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  protected methodLabel(order: AdminOrder): string {
    if (order.method === 'pix') {
      return 'Pix';
    }
    return order.installments > 1 ? `Cartão em ${order.installments}x` : 'Cartão à vista';
  }

  protected percent(value: string): string {
    return `${percentFormat.format(Number(value))}%`;
  }
}
