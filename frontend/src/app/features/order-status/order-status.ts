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
import { toApiError } from '../../core/api/api-error';
import { type OrderStatus as Status } from '../../core/api/models';
import { type OrderWatch, OrderWatcher } from '../../core/api/order-watcher';
import { BrlPipe } from '../../core/money/brl.pipe';
import { ActiveOrderStore } from '../../core/state/active-order.store';
import { CatalogStore } from '../../core/state/catalog.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { Button, Icon, type IconName, PixelFrame, Progress } from '../../shared';
import { LevelUp } from './level-up';
import { PixPayment } from './pix-payment';

/** Depois disso a tela para de prometer o QR Code "em instantes" e oferece uma saída. */
export const LATE_CODE_MS = 60_000;

interface Ending {
  readonly icon: IconName;
  readonly title: string;
  readonly text: string;
  readonly retry: boolean;
}

const ENDINGS: Readonly<Record<Exclude<Status, 'pending' | 'paid'>, Ending>> = {
  declined: {
    icon: 'card',
    title: 'O pagamento não passou',
    text: 'O banco recusou e nada foi cobrado. Seus presentes continuam na Mochila: tente outro cartão ou o Pix.',
    retry: true,
  },
  expired: {
    icon: 'refresh',
    title: 'O Pix fugiu!',
    text: 'O prazo para pagar acabou e nada foi cobrado. Seus presentes continuam na Mochila: é só gerar outro Pix.',
    retry: true,
  },
  refunded: {
    icon: 'heart',
    title: 'Pagamento devolvido',
    text: 'O valor voltou para você e o recado saiu do mural. O carinho a gente guarda. Dúvidas? Fale com John ou Laila.',
    retry: false,
  },
};
const MISSING: Ending = {
  icon: 'lock',
  title: 'Pedido não encontrado',
  text: 'Por segurança, um pedido só abre no navegador em que foi feito. Se você já pagou, fique tranquilo: a confirmação chega por e-mail.',
  retry: false,
};

@Component({
  selector: 'app-order-status',
  imports: [BrlPipe, Button, Icon, LevelUp, PixelFrame, PixPayment, Progress, RouterLink],
  templateUrl: './order-status.html',
  styleUrl: './order-status.css',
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
    const status = this.order()?.status;
    if (status === undefined) {
      return this.closed() && this.error()?.kind === 'not-found' ? MISSING : null;
    }
    return status === 'pending' || status === 'paid' ? null : ENDINGS[status];
  });

  protected readonly simulating = signal(false);
  protected readonly simulateError = signal<string | null>(null);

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
    this.simulateError.set(null);
    try {
      await this.api.simulatePayment(orderId);
      await this.watch()?.refresh();
    } catch (cause) {
      this.simulateError.set(toApiError(cause).message);
    } finally {
      this.simulating.set(false);
    }
  }
}
