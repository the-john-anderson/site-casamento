import {
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { ApiClient } from '../../core/api/api-client';
import { type ImmortalTierId, type OrderView } from '../../core/api/models';
import { type OrderWatch, OrderWatcher } from '../../core/api/order-watcher';
import { BrlPipe } from '../../core/money/brl.pipe';
import { ActiveOrderStore } from '../../core/state/active-order.store';
import { CatalogStore } from '../../core/state/catalog.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { Button } from '../../shared';
import { PayIcon, type PayIconName } from '../mochila/pay-icon';
import { LevelUp } from './level-up';
import { PixPayment } from './pix-payment';

/** Depois disso a tela para de prometer o QR Code "em instantes" e oferece uma saída. */
export const LATE_CODE_MS = 60_000;

interface Ending {
  readonly icon: PayIconName;
  readonly title: string;
  readonly text: string;
  readonly retry: boolean;
}

const MISSING: Ending = {
  icon: 'lock',
  title: 'Pedido não encontrado',
  text: 'Por segurança, um pedido só pode ser consultado no navegador em que foi feito. Se você já pagou, o recibo chega por e-mail assim que o pagamento é confirmado.',
  retry: false,
};

const TIER_NAMES: Readonly<Record<Exclude<ImmortalTierId, 'none'>, string>> = {
  common: 'Recado Comum',
  gold: 'Recado Imortal Dourado',
  legendary: 'Modo Lendário',
};

function endingFor({ status, method, immortal_tier }: OrderView): Ending | null {
  switch (status) {
    case 'pending':
    case 'paid':
      return null;
    case 'declined':
      return {
        icon: 'alert',
        title: 'Pagamento não autorizado',
        text: 'O pagamento não foi autorizado e nada foi cobrado. Os presentes continuam na sua Mochila para você tentar novamente com cartão ou Pix.',
        retry: true,
      };
    case 'expired':
      if (method === 'credit_card') {
        return {
          icon: 'alert',
          title: 'Pagamento não confirmado',
          text: 'A operadora do cartão não confirmou este pagamento, e o pedido foi encerrado. Os presentes continuam na sua Mochila para você tentar novamente com cartão ou Pix.',
          retry: true,
        };
      }
      return {
        icon: 'clock',
        title: 'Prazo do Pix expirado',
        text: 'Não recebemos o pagamento dentro do prazo. Não pague mais este código. Se você já pagou, não pague de novo: a confirmação pode demorar, e o recibo chega por e-mail. Se não pagou, os presentes continuam na sua Mochila para você gerar um novo código Pix.',
        retry: true,
      };
    case 'refunded':
      return {
        icon: 'refund',
        title: 'Pagamento estornado',
        text: [
          'O valor foi devolvido pelo mesmo meio de pagamento.',
          method === 'credit_card'
            ? 'No cartão, ele aparece na fatura conforme o prazo da operadora.'
            : '',
          immortal_tier === 'none' ? '' : 'O recado deste pedido foi removido do mural.',
          'Em caso de dúvida, fale com John ou Laila.',
        ]
          .filter(Boolean)
          .join(' '),
        retry: false,
      };
  }
}

@Component({
  selector: 'app-order-status',
  imports: [BrlPipe, Button, LevelUp, PayIcon, PixPayment, RouterLink],
  templateUrl: './order-status.html',
  styleUrls: ['../mochila/payment-surface.css', './order-status.css'],
})
export class OrderStatus {
  /** Vem da rota `/pedido/:id`. */
  readonly id = input.required<string>();

  private readonly api = inject(ApiClient);
  private readonly watcher = inject(OrderWatcher);
  private readonly activeOrder = inject(ActiveOrderStore);
  private readonly mochila = inject(MochilaStore);
  protected readonly catalog = inject(CatalogStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);

  private readonly watch = signal<OrderWatch | null>(null);
  protected readonly order = computed(() => this.watch()?.order() ?? null);
  protected readonly closed = computed(() => this.watch()?.mode() === 'closed');
  protected readonly error = computed(() => this.watch()?.error() ?? null);
  /** O pagamento caiu agora, ou o convidado ainda não tinha visto que caiu. */
  protected readonly fresh = signal(false);
  protected readonly ending = computed<Ending | null>(() => {
    const order = this.order();
    if (order) {
      return endingFor(order);
    }
    return this.closed() && this.error()?.kind === 'not-found' ? MISSING : null;
  });

  protected readonly simulating = signal(false);
  protected readonly simulateFailed = signal(false);

  private readonly missingCode = computed(() => {
    const order = this.order();
    return order?.status === 'pending' && order.method === 'pix' && order.pix === null;
  });
  protected readonly codeIsLate = signal(false);

  /** Título da tela já com resposta. O Level Up cuida do foco dele. */
  private readonly title = viewChild<ElementRef<HTMLElement>>('title');

  constructor() {
    void this.catalog.load();
    effect((onCleanup) => {
      this.codeIsLate.set(false);
      if (this.missingCode()) {
        const timer = setTimeout(() => {
          this.codeIsLate.set(true);
        }, LATE_CODE_MS);
        onCleanup(() => {
          clearTimeout(timer);
        });
      }
    });
    // Vindo do checkout, o botão em foco deixou de existir. No primeiro carregamento o foco é do navegador.
    let needsFocus = this.router.navigated;
    effect(() => {
      const title = this.title()?.nativeElement;
      if (title && needsFocus) {
        needsFocus = false;
        title.focus({ preventScroll: true });
      }
    });
    effect((onCleanup) => {
      const id = this.id();
      const watch = untracked(() => this.watcher.watch(id, this.destroyRef));
      this.watch.set(watch);
      this.fresh.set(false);
      onCleanup(() => {
        watch.stop();
      });
    });
    effect(() => {
      const order = this.order();
      const missing = this.ending() === MISSING;
      if (!this.mochila.restored()) {
        return;
      }
      if (order?.status === 'pending') {
        this.fresh.set(true);
      }
      untracked(() => {
        if (order && this.activeOrder.settle(order)) {
          this.fresh.set(true);
        } else if (missing) {
          this.activeOrder.forget(this.id());
        }
      });
    });
  }

  protected tierName(tier: Exclude<ImmortalTierId, 'none'>): string {
    return (
      this.catalog.catalog()?.immortal_tiers.find(({ id }) => id === tier)?.name ?? TIER_NAMES[tier]
    );
  }

  /** Sem código não há como pagar este pedido: a Mochila pode virar outro sem risco de pagar dois. */
  protected async startOver(): Promise<void> {
    this.activeOrder.discard(this.id());
    await this.router.navigate(['/mochila']);
  }

  protected retry(): void {
    const id = this.id();
    this.watch()?.stop();
    this.watch.set(this.watcher.watch(id, this.destroyRef));
  }

  protected async simulate(orderId: string): Promise<void> {
    if (this.simulating()) {
      return;
    }
    this.simulating.set(true);
    this.simulateFailed.set(false);
    try {
      await this.api.simulatePayment(orderId);
      await this.watch()?.refresh();
    } catch {
      this.simulateFailed.set(true);
    } finally {
      this.simulating.set(false);
    }
  }
}
