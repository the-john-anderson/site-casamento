import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormField, type ReadonlyFieldTree, submit } from '@angular/forms/signals';
import { Router } from '@angular/router';

import { ApiClient } from '../../core/api/api-client';
import { type ApiError, type ApiErrorKind, toApiError } from '../../core/api/api-error';
import { type OrderRequest, type PaymentMethod } from '../../core/api/models';
import { BrlPipe } from '../../core/money/brl.pipe';
import { cents, formatBrl } from '../../core/money/money';
import { ActiveOrderStore } from '../../core/state/active-order.store';
import { CatalogStore } from '../../core/state/catalog.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { OrderDraftStore } from '../../core/state/order-draft.store';
import { Button, Icon, TextField } from '../../shared';
import {
  maskCardNumber,
  maskCpf,
  maskCvv,
  maskExpiry,
  maskPhone,
  maskPostalCode,
} from './br-documents';
import {
  checkoutForm,
  type CheckoutModel,
  EMPTY_CARD,
  mapServerErrors,
  type ServerProblem,
  toPaymentFields,
} from './checkout-form';
import { InputMask } from './input-mask';
import { installmentOptions } from './installments';
import { TierPicker } from './tier-picker';

interface Failure {
  readonly title: string;
  readonly messages: readonly string[];
  readonly offerPix: boolean;
}

interface SummaryEntry {
  readonly message: string;
  readonly field: ReadonlyFieldTree<unknown> | null;
}

/** Sem resposta clara, o pedido pode existir: a repetição precisa da mesma chave. */
const MAY_HAVE_CHARGED: ReadonlySet<ApiErrorKind> = new Set<ApiErrorKind>([
  'network',
  'contract',
  'payment-unavailable',
  'internal',
  'unknown',
]);
const SAFE_RETRY =
  'Fique nesta página e toque em pagar de novo: se o pedido já entrou, a gente reconhece e não cobra duas vezes.';

@Component({
  selector: 'app-checkout',
  imports: [BrlPipe, Button, FormField, Icon, InputMask, TextField, TierPicker],
  templateUrl: './checkout.html',
  styleUrl: './checkout.css',
})
export class Checkout {
  protected readonly mochila = inject(MochilaStore);
  protected readonly draft = inject(OrderDraftStore);
  private readonly catalog = inject(CatalogStore);
  private readonly api = inject(ApiClient);
  private readonly activeOrder = inject(ActiveOrderStore);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private destroyed = false;

  protected readonly payment = computed(() => this.catalog.catalog()?.payment ?? null);
  protected readonly totalProblem = computed(() => this.findTotalProblem());

  protected readonly wantsImmortal = computed(() => this.draft.selectedTier() !== 'none');

  private readonly model = signal<CheckoutModel>({
    nickname: this.draft.nickname(),
    message: this.draft.message(),
    full_name: '',
    cpf: '',
    email: '',
    method: untracked(this.payment)?.methods[0] ?? 'pix',
    card: EMPTY_CARD,
  });
  protected readonly form = checkoutForm(this.model, {
    nicknameMax: computed(() => this.catalog.catalog()?.limits.nickname_max_length ?? 40),
    messageMax: computed(() => this.catalog.catalog()?.limits.message_max_length ?? 280),
    wantsImmortal: this.wantsImmortal,
    totalProblem: this.totalProblem,
  });

  protected readonly method = computed(() => this.model().method);
  protected readonly sending = computed(() => this.form().submitting());

  protected readonly installmentChoices = computed(() => {
    const payment = this.payment();
    return payment ? installmentOptions(this.draft.total(), payment) : [];
  });
  private readonly wantedInstallments = signal(1);
  /** Se o total cair e a parcela escolhida deixar de existir, vale a maior que sobrou. */
  protected readonly installments = computed(() =>
    Math.min(this.wantedInstallments(), Math.max(1, this.installmentChoices().length)),
  );

  protected readonly failure = signal<Failure | null>(null);
  private readonly showErrors = signal(false);
  protected readonly summary = computed<readonly SummaryEntry[]>(() => {
    if (!this.showErrors()) {
      return [];
    }
    const seen = new Set<unknown>();
    return this.form()
      .errorSummary()
      .filter(({ fieldTree }) => !seen.has(fieldTree) && seen.add(fieldTree))
      .map(({ message, fieldTree }) => ({
        message: message ?? 'Confira este campo.',
        field: fieldTree === this.form ? null : fieldTree,
      }));
  });
  private readonly problems = viewChild<ElementRef<HTMLElement>>('problems');

  protected readonly maskCpf = maskCpf;
  protected readonly maskCardNumber = maskCardNumber;
  protected readonly maskExpiry = maskExpiry;
  protected readonly maskCvv = maskCvv;
  protected readonly maskPostalCode = maskPostalCode;
  protected readonly maskPhone = maskPhone;

  constructor() {
    // Apelido e recado são públicos: ficam no rascunho para sobreviver a um pulo até a lojinha.
    effect(() => {
      this.syncDraft();
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.model.update((model) => ({
        ...model,
        full_name: '',
        cpf: '',
        email: '',
        card: EMPTY_CARD,
      }));
    });
  }

  protected choose(method: PaymentMethod): void {
    this.model.update((model) => ({ ...model, method }));
    this.failure.set(null);
    // O envio que falhou marcou tudo como tocado: os campos do cartão não nascem com erro.
    this.showErrors.set(false);
    this.form.card().reset();
  }

  protected chooseInstallments(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.wantedInstallments.set(Number(event.target.value));
    }
  }

  protected goTo(entry: SummaryEntry): void {
    entry.field?.().focusBoundControl();
  }

  /** `submit` marca os campos como tocados e ignora um segundo envio enquanto o primeiro voa. */
  protected async pay(event: Event): Promise<void> {
    event.preventDefault();
    if (this.sending()) {
      return;
    }
    this.failure.set(null);
    this.showErrors.set(true);
    const valid = await submit(this.form, () => this.send());
    // Queda de rede e cartão recusado não são erro de campo: para o `submit` deu tudo certo.
    if ((!valid || this.failure() !== null) && !this.destroyed) {
      this.focusProblems();
    }
  }

  private async send(): Promise<readonly ServerProblem[]> {
    const order = this.buildOrder();
    try {
      const { id } = await this.api.createOrder(order, this.draft.idempotencyKeyFor(order));
      this.activeOrder.track(id);
      this.clearCard();
      if (!this.destroyed) {
        await this.router.navigate(['/pedido', id]);
      }
      return [];
    } catch (cause) {
      return this.explain(toApiError(cause));
    }
  }

  private explain(error: ApiError): readonly ServerProblem[] {
    const { mapped, rest } = mapServerErrors(this.form, error.fieldErrors);
    if (error.kind === 'payment-declined') {
      this.draft.renewIdempotencyKey();
      this.clearCard();
    } else if (error.kind === 'idempotency-conflict') {
      this.draft.renewIdempotencyKey();
    }
    if (mapped.length === 0 || rest.length > 0) {
      this.failure.set(toFailure(error, rest));
    }
    return mapped;
  }

  private buildOrder(): OrderRequest {
    this.syncDraft();
    return {
      ...this.draft.toPublicFields(),
      ...toPaymentFields(this.model(), this.installments()),
    };
  }

  private syncDraft(): void {
    const { nickname, message } = this.model();
    this.draft.nickname.set(nickname);
    this.draft.message.set(message);
  }

  private clearCard(): void {
    this.model.update((model) => ({ ...model, card: EMPTY_CARD }));
    this.form.card().reset();
  }

  private focusProblems(): void {
    afterNextRender(
      () => {
        this.problems()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  private findTotalProblem(): string | null {
    const catalog = this.catalog.catalog();
    const total = this.draft.total();
    if (!catalog) {
      return null;
    }
    const { min_charge: floor } = catalog.payment;
    if (total < floor) {
      const missing = formatBrl(cents(floor - total));
      return `Por nós valia até um centavo, mas o meio de pagamento só cobra a partir de ${formatBrl(floor)}. Faltam ${missing}.`;
    }
    const { max_order_total: limit } = catalog.limits;
    return total > limit
      ? `O máximo por pedido é ${formatBrl(limit)}. Dá para dividir em dois pedidos.`
      : null;
  }
}

function toFailure(error: ApiError, details: readonly string[]): Failure {
  const messages = details.length > 0 ? details : [error.message];
  if (error.kind === 'payment-declined') {
    return {
      title: 'O cartão usou Esquiva!',
      messages: [error.message, 'Nada foi cobrado e sua Mochila continua cheia.'],
      offerPix: true,
    };
  }
  if (MAY_HAVE_CHARGED.has(error.kind)) {
    return {
      title: 'O pedido não respondeu',
      messages: [...messages, SAFE_RETRY],
      offerPix: false,
    };
  }
  if (error.kind === 'rate-limited') {
    const seconds = error.retryAfterSeconds;
    return {
      title: 'Muitas tentativas seguidas',
      messages: seconds === null ? messages : [...messages, `Tente de novo em ${seconds} s.`],
      offerPix: false,
    };
  }
  return { title: 'Não deu para fechar o pedido', messages, offerPix: false };
}
