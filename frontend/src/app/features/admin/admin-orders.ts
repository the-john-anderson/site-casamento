import {
  afterNextRender,
  Component,
  DOCUMENT,
  ElementRef,
  inject,
  Injector,
  signal,
} from '@angular/core';

import { ApiClient } from '../../core/api/api-client';
import { type ApiError, toApiError } from '../../core/api/api-error';
import { type AdminOrder, type ImmortalTierId, type OrderStatus } from '../../core/api/models';
import { FullDatePipe } from '../../core/dates/dates';
import { BACKUP_RETENTION_DAYS } from '../../core/legal/legal';
import { BrlPipe } from '../../core/money/brl.pipe';
import { PagedList } from '../../core/state/paged-list';
import { Button, Dialog, Icon } from '../../shared';
import { AdminProblem } from './admin-problem';

const STATUS_LABELS: Readonly<Record<OrderStatus, string>> = {
  pending: 'Aguardando',
  paid: 'Pago',
  declined: 'Recusado',
  expired: 'Expirado',
  refunded: 'Estornado',
};
const TIER_LABELS: Readonly<Record<ImmortalTierId, string>> = {
  none: 'Recado',
  common: 'Recado Comum',
  gold: 'Recado Imortal Dourado',
  legendary: 'Modo Lendário',
};
const percentFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

@Component({
  selector: 'app-admin-orders',
  imports: [AdminProblem, BrlPipe, Button, Dialog, FullDatePipe, Icon],
  templateUrl: './admin-orders.html',
  styleUrl: './admin-orders.css',
})
export class AdminOrders {
  private readonly api = inject(ApiClient);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly orders = new PagedList<AdminOrder>(async (before) => {
    const page = await this.api.getAdminOrders({ before, limit: 25 });
    return { items: page.orders, next: page.next_before };
  });
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());
  /** Pedido à espera de confirmação. Continua preenchido enquanto o diálogo fecha. */
  protected readonly candidate = signal<AdminOrder | null>(null);
  protected readonly confirming = signal(false);
  protected readonly erasing = signal<ReadonlySet<string>>(new Set());
  protected readonly failure = signal<{ readonly id: string; readonly error: ApiError } | null>(
    null,
  );
  protected readonly announcement = signal('');
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly tierLabels = TIER_LABELS;
  protected readonly backupDays = BACKUP_RETENTION_DAYS;

  constructor() {
    void this.orders.refresh();
  }

  protected toggle(id: string): void {
    this.expanded.update((open) => {
      const next = new Set(open);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  /** O apelido do mural, se houver, com o nome completo embaixo. */
  protected who(order: AdminOrder): { readonly name: string; readonly detail: string } {
    if (order.anonymized_at !== null) {
      return { name: 'Dados apagados', detail: `Pedido ${shortId(order)}` };
    }
    const payer = order.payer_name ?? 'Sem nome';
    if (order.nickname !== null) {
      return { name: order.nickname, detail: payer };
    }
    return {
      name: payer,
      detail: order.immortal_tier === 'none' ? 'Sem recado' : 'Recado como Anônimo',
    };
  }

  /** Como botões, avisos e leitores de tela chamam o pedido. */
  protected reference(order: AdminOrder): string {
    return order.anonymized_at === null
      ? `pedido de ${this.who(order).name}`
      : `pedido ${shortId(order)}`;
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

  /** Sessão vencida: só uma navegação completa passa de novo pelo login do Cloudflare Access. */
  protected needsLogin({ kind }: ApiError): boolean {
    return ['unauthorized', 'forbidden', 'network'].includes(kind);
  }

  protected askToErase(order: AdminOrder): void {
    this.candidate.set(order);
    this.confirming.set(true);
  }

  protected confirmErase(): void {
    const order = this.candidate();
    this.confirming.set(false);
    if (order) {
      void this.erase(order);
    }
  }

  /** Não tem volta, então a tela só muda depois que o servidor confirma. Repetir é seguro. */
  private async erase({ id }: AdminOrder): Promise<void> {
    if (this.erasing().has(id)) {
      return;
    }
    this.erasing.update((ids) => new Set(ids).add(id));
    this.failure.set(null);
    this.announcement.set('');
    try {
      const erased = await this.api.anonymizeOrder(id);
      this.orders.update(id, () => erased);
      this.announcement.set(`Dados pessoais apagados do ${this.reference(erased)}.`);
      this.keepFocusOn(id);
    } catch (cause) {
      this.failure.set({ id, error: toApiError(cause) });
    } finally {
      this.erasing.update((ids) => new Set([...ids].filter((other) => other !== id)));
    }
  }

  /** O botão de apagar sai da tela. Sem isto, quem usa teclado voltaria ao começo da página. */
  private keepFocusOn(id: string): void {
    afterNextRender(
      () => {
        if (this.document.activeElement === this.document.body) {
          this.host.nativeElement
            .querySelector<HTMLElement>(`[data-order="${id}"] .toggle button`)
            ?.focus();
        }
      },
      { injector: this.injector },
    );
  }
}

function shortId({ id }: AdminOrder): string {
  return id.slice(-12);
}
