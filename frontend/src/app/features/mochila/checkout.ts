import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  Injector,
  linkedSignal,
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
import { type PaymentAttempt, PaymentAttemptStore } from '../../core/state/payment-attempt.store';
import { Button, Icon, TextField } from '../../shared';
import {
  type CardBrand,
  cardBrand,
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
import { type InstallmentOption, installmentOptions, loweredNotice } from './installments';
import { TierPicker } from './tier-picker';

interface Failure {
  readonly title: string;
  readonly messages: readonly string[];
  readonly offerPix: boolean;
  /** 409: a tentativa que o convidado pode abandonar, sabendo que ela talvez tenha sido cobrada. */
  readonly conflict: PaymentAttempt | null;
}

interface InstallmentPlan {
  readonly count: number;
  /** Por que a escolha do convidado foi trocada, ou vazio. */
  readonly notice: string;
}

interface SummaryEntry {
  readonly message: string;
  readonly field: ReadonlyFieldTree<unknown> | null;
}

/**
 * O servidor devolve estes antes de reservar a chave: este envio não cobrou nada. `rate-limited`
 * fica de fora porque também sai depois da reserva: nele, e no 503, só vale `not_charged`.
 */
const REFUSED_BEFORE_CHARGE: ReadonlySet<ApiErrorKind> = new Set<ApiErrorKind>([
  'validation',
  'unknown-item',
  'message-rejected',
  'immortal-needs-message',
  'below-floor',
  'above-limit',
  'installments-invalid',
  'idempotency-key-missing',
  'payload-too-large',
]);
const SAFE_RETRY =
  'Fique nesta página e toque em pagar de novo sem mudar nada: se o pedido já entrou, a gente reconhece e não cobra duas vezes.';
const ORDER_PAGE_FAILED: Failure = {
  title: 'Seu pedido já foi criado',
  messages: [
    'Só a próxima tela não carregou. Não pague de novo: confira a conexão e toque em "Voltar ao pedido", no alto da página.',
  ],
  offerPix: false,
  conflict: null,
};

@Component({
  selector: 'app-checkout',
  imports: [BrlPipe, Button, FormField, Icon, InputMask, TextField, TierPicker],
  templateUrl: './checkout.html',
  styleUrl: './checkout.css',
  host: { '(window:beforeunload)': 'warnBeforeLeaving($event)' },
})
export class Checkout {
  protected readonly mochila = inject(MochilaStore);
  protected readonly draft = inject(OrderDraftStore);
  private readonly catalog = inject(CatalogStore);
  private readonly api = inject(ApiClient);
  private readonly activeOrder = inject(ActiveOrderStore);
  private readonly attempts = inject(PaymentAttemptStore);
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

  private readonly brand = computed(() => cardBrand(this.model().card.number));
  /** O que o total permite, antes de saber a bandeira. */
  private readonly possibleInstallments = computed(() => this.installmentsFor(null));
  protected readonly longestPlan = computed(() => this.possibleInstallments().length);
  protected readonly longestCommonPlan = computed(
    () => this.possibleInstallments().filter(({ extended }) => !extended).length,
  );
  private readonly installmentChoices = computed(() => this.installmentsFor(this.brand()));
  protected readonly commonChoices = computed(() =>
    this.installmentChoices().filter(({ extended }) => !extended),
  );
  protected readonly extendedChoices = computed(() =>
    this.installmentChoices().filter(({ extended }) => extended),
  );
  /**
   * Se a parcela escolhida deixar de existir, vale a maior que sobrou, com aviso. Ela não volta
   * sozinha: o convidado confere e escolhe de novo se quiser.
   */
  private readonly plan = linkedSignal<number, InstallmentPlan>({
    source: () => Math.max(1, this.installmentChoices().length),
    computation: (most, previous) => {
      const plan = previous?.value ?? { count: 1, notice: '' };
      if (plan.count <= most) {
        return plan;
      }
      const reason = untracked(this.longestPlan) > most ? 'brand' : 'total';
      return { count: most, notice: loweredNotice(plan.count, most, reason) };
    },
  });
  protected readonly installments = computed(() => this.plan().count);
  protected readonly installmentsNotice = computed(() => this.plan().notice);

  protected readonly failure = signal<Failure | null>(null);
  /** Lembrete de uma tentativa sem resposta, de antes de recarregar ou de trocar a forma de pagar. */
  protected readonly unresolved = computed(
    () => this.attempts.unresolved() && !this.sending() && this.failure() === null,
  );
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
      this.plan.set({ count: Number(event.target.value), notice: '' });
    }
  }

  protected goTo(entry: SummaryEntry): void {
    entry.field?.().focusBoundControl();
  }

  /** `submit` marca os campos como tocados e ignora um segundo envio enquanto o primeiro voa. */
  protected async pay(event: Event, abandoned: PaymentAttempt | null = null): Promise<void> {
    event.preventDefault();
    if (this.sending()) {
      return;
    }
    this.failure.set(null);
    this.showErrors.set(true);
    const valid = await submit(this.form, () => this.send(abandoned));
    // Queda de rede e cartão recusado não são erro de campo: para o `submit` deu tudo certo.
    if ((!valid || this.failure() !== null) && !this.destroyed) {
      this.focusProblems();
    }
  }

  /** Só enquanto a resposta não vem ou se o navegador não guardou a chave da tentativa. */
  protected warnBeforeLeaving(event: BeforeUnloadEvent): void {
    if (this.sending() || this.attempts.onlyInMemory()) {
      event.preventDefault();
    }
  }

  private async send(abandoned: PaymentAttempt | null): Promise<readonly ServerProblem[]> {
    if (abandoned) {
      this.attempts.abandon(abandoned);
    }
    const order = this.buildOrder();
    const attempt = this.attempts.begin(order);
    let id: string;
    try {
      ({ id } = await this.api.createOrder(order, attempt.key));
    } catch (cause) {
      return this.explain(toApiError(cause), attempt, order.payment.method);
    }
    this.activeOrder.track(id);
    this.attempts.accepted(attempt);
    this.clearCard();
    if (!this.destroyed) {
      try {
        await this.router.navigate(['/pedido', id]);
      } catch {
        // A tela do pedido é baixada na hora: sem rede, o pedido existe mas ela não abre.
        this.failure.set(ORDER_PAGE_FAILED);
      }
    }
    return [];
  }

  private explain(
    error: ApiError,
    attempt: PaymentAttempt,
    method: PaymentMethod,
  ): readonly ServerProblem[] {
    const { mapped, rest } = mapServerErrors(this.form, error.fieldErrors);
    if (error.kind === 'payment-declined') {
      this.attempts.notCharged(attempt);
      this.clearCard();
    } else if (error.notCharged) {
      this.attempts.notCharged(attempt);
    } else if (REFUSED_BEFORE_CHARGE.has(error.kind)) {
      this.attempts.refused(attempt);
    } else {
      this.attempts.unanswered(attempt);
    }
    if (mapped.length === 0 || rest.length > 0) {
      this.failure.set(toFailure(error, rest, attempt, method));
    }
    return mapped;
  }

  private installmentsFor(brand: CardBrand | null): readonly InstallmentOption[] {
    const payment = this.payment();
    return payment ? installmentOptions(this.draft.total(), payment, brand) : [];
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

function toFailure(
  error: ApiError,
  details: readonly string[],
  attempt: PaymentAttempt,
  method: PaymentMethod,
): Failure {
  const messages = details.length > 0 ? details : [error.message];
  const plain = { offerPix: false, conflict: null };
  const isCard = method === 'credit_card';
  if (error.kind === 'payment-declined') {
    return {
      ...plain,
      title: isCard ? 'O cartão usou Esquiva!' : 'O banco não aceitou os dados',
      messages: [error.message, 'Nada foi cobrado e sua Mochila continua cheia.'],
      offerPix: isCard,
    };
  }
  if (error.kind === 'idempotency-conflict') {
    return {
      ...plain,
      title: 'Uma tentativa anterior pode ter sido cobrada',
      messages: [
        'Ela chegou até nós com outros dados, e este navegador não soube como terminou. Por isso não cobramos nada agora.',
        'Confira o aplicativo do banco e o seu e-mail antes de pagar de novo.',
        'Para retomar aquele pedido, repita os mesmos dados, presentes e forma de pagamento e toque em pagar: a gente reconhece e não cobra duas vezes.',
      ],
      conflict: attempt,
    };
  }
  if (error.kind === 'rate-limited') {
    const seconds = error.retryAfterSeconds;
    return {
      ...plain,
      title: 'Muitas tentativas seguidas',
      messages: [
        ...messages,
        ...(seconds === null ? [] : [`Tente de novo em ${seconds} s.`]),
        ...(error.notCharged ? [] : [SAFE_RETRY]),
      ],
    };
  }
  if (error.notCharged) {
    return {
      ...plain,
      title: 'O pagamento não foi feito',
      messages: [...messages, 'Nada foi cobrado e sua Mochila continua cheia.'],
      offerPix: isCard,
    };
  }
  if (!REFUSED_BEFORE_CHARGE.has(error.kind)) {
    return { ...plain, title: 'O pedido não respondeu', messages: [...messages, SAFE_RETRY] };
  }
  return { ...plain, title: 'Não deu para fechar o pedido', messages };
}
