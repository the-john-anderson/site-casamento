import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormField, type ReadonlyFieldTree, submit } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';

import { ApiClient } from '../../core/api/api-client';
import { type ApiError, toApiError } from '../../core/api/api-error';
import { type OrderRequest, type PaymentMethod } from '../../core/api/models';
import { PRIVACY_VERSION } from '../../core/legal/legal';
import { BrlPipe } from '../../core/money/brl.pipe';
import { cents, formatBrl } from '../../core/money/money';
import { ActiveOrderStore } from '../../core/state/active-order.store';
import { CatalogStore } from '../../core/state/catalog.store';
import { OrderDraftStore } from '../../core/state/order-draft.store';
import { type PaymentAttempt, PaymentAttemptStore } from '../../core/state/payment-attempt.store';
import { Button } from '../../shared';
import { BagSummary } from './bag-summary';
import {
  cardBrand,
  cvvLengths,
  maskCardNumber,
  maskCpf,
  maskCvv,
  maskExpiry,
  maskPhone,
  maskPostalCode,
} from './br-documents';
import { CardBrandBadge } from './card-brand-badge';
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
import { MessageStep } from './message-step';
import { PayIcon } from './pay-icon';
import {
  ORDER_PAGE_FAILED,
  type PaymentFailure,
  REFUSED_BEFORE_CHARGE,
  toFailure,
} from './payment-failure';
import { PaymentField } from './payment-field';

interface SummaryEntry {
  readonly message: string;
  readonly field: ReadonlyFieldTree<unknown> | null;
}

@Component({
  selector: 'app-checkout',
  imports: [
    BagSummary,
    BrlPipe,
    Button,
    CardBrandBadge,
    FormField,
    InputMask,
    MessageStep,
    PayIcon,
    PaymentField,
    RouterLink,
  ],
  templateUrl: './checkout.html',
  styleUrls: ['./payment-surface.css', './checkout.css'],
  host: { '(window:beforeunload)': 'warnBeforeLeaving($event)' },
})
export class Checkout {
  protected readonly draft = inject(OrderDraftStore);
  private readonly catalog = inject(CatalogStore);
  private readonly api = inject(ApiClient);
  private readonly activeOrder = inject(ActiveOrderStore);
  private readonly attempts = inject(PaymentAttemptStore);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly window = inject(DOCUMENT).defaultView;
  private destroyed = false;

  protected readonly payment = computed(() => this.catalog.catalog()?.payment ?? null);
  protected readonly totalProblem = computed(() => this.findTotalProblem());

  /** Apelido e recado são públicos e vêm do rascunho, que os apaga quando o pedido é pago. */
  private readonly model = linkedSignal<Pick<CheckoutModel, 'nickname' | 'message'>, CheckoutModel>(
    {
      source: () => ({ nickname: this.draft.nickname(), message: this.draft.message() }),
      computation: (text, previous) => ({
        ...(previous?.value ?? {
          full_name: '',
          cpf: '',
          email: '',
          accept_terms: false,
          method: untracked(this.payment)?.methods[0] ?? 'pix',
          card: EMPTY_CARD,
        }),
        ...text,
      }),
    },
  );
  protected readonly form = checkoutForm(this.model, {
    nicknameMax: computed(() => this.catalog.catalog()?.limits.nickname_max_length ?? 40),
    messageMax: computed(() => this.catalog.catalog()?.limits.message_max_length ?? 280),
    wantsMessage: this.draft.wantsMessage,
    totalProblem: this.totalProblem,
  });

  protected readonly method = computed(() => this.model().method);
  protected readonly sending = computed(() => this.form().submitting());
  protected readonly termsProblem = computed(() => {
    const terms = this.form.accept_terms();
    return terms.touched() ? (terms.errors()[0]?.message ?? null) : null;
  });

  protected readonly brand = computed(() => cardBrand(this.model().card.number));
  protected readonly cvvHint = computed(() => {
    const lengths = cvvLengths(this.brand());
    const side = lengths.length > 1 ? '' : lengths[0] === 4 ? ', na frente' : ', no verso';
    return `${lengths.join(' ou ')} dígitos${side}`;
  });

  protected readonly installmentChoices = computed(() => {
    const payment = this.payment();
    return payment ? installmentOptions(this.draft.total(), payment, this.brand()) : [];
  });
  /** Quando a bandeira ou o total reduz o máximo, fica a maior opção que ainda vale. */
  protected readonly installments = linkedSignal<number, number>({
    source: () => Math.max(1, this.installmentChoices().length),
    computation: (most, previous) => Math.min(previous?.value ?? 1, most),
  });
  protected readonly longestPlan = computed(() => this.installmentChoices().length);
  protected readonly plan = computed(() => this.installmentChoices()[this.installments() - 1]);
  /** O leitor de tela anuncia esta linha quando a parcela muda. */
  protected readonly planLabel = computed(() => {
    const plan = this.plan();
    if (this.method() === 'pix') {
      return 'Pix, à vista';
    }
    return `Cartão de crédito, ${plan && plan.count > 1 ? plan.label : 'à vista'}`;
  });

  protected readonly failure = signal<PaymentFailure | null>(null);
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
      .map(({ kind, message, fieldTree }) => ({
        // O servidor recusa apelido e recado com o humor do mural: aqui vai a versão neutra.
        message:
          kind === 'server' && (fieldTree === this.form.nickname || fieldTree === this.form.message)
            ? 'O recado para o mural não foi aceito. Revise o texto.'
            : (message ?? 'Confira este campo.'),
        field: fieldTree === this.form ? null : fieldTree,
      }));
  });
  private readonly problems = viewChild<ElementRef<HTMLElement>>('problems');
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  protected readonly maskCpf = maskCpf;
  protected readonly maskCardNumber = maskCardNumber;
  protected readonly maskExpiry = maskExpiry;
  protected readonly maskCvv = (text: string): string => maskCvv(text, this.brand());
  protected readonly maskPostalCode = maskPostalCode;
  protected readonly maskPhone = maskPhone;

  constructor() {
    // O rascunho sobrevive a um pulo até a lojinha; o resto do formulário some com a tela.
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

  protected goToPayment(): void {
    this.heading().nativeElement.focus();
  }

  protected choose(method: PaymentMethod): void {
    this.model.update((model) => ({ ...model, method }));
    this.failure.set(null);
    // O envio que falhou marcou tudo como tocado: os campos do cartão não nascem com erro.
    this.showErrors.set(false);
    this.form.card().reset();
  }

  /** O botão some com o aviso: o foco segue para a forma de pagamento que passou a valer. */
  protected switchToPix(): void {
    this.choose('pix');
    afterNextRender(
      () => {
        this.element.nativeElement
          .querySelector<HTMLInputElement>('input[name="method"][value="pix"]')
          ?.focus();
      },
      { injector: this.injector },
    );
  }

  protected chooseInstallments(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.installments.set(Number(event.target.value));
    }
  }

  protected goTo(entry: SummaryEntry): void {
    entry.field?.().focusBoundControl();
  }

  protected reload(): void {
    this.window?.location.reload();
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
    const waiting = this.sending() && this.attempts.unresolved();
    if (waiting || this.attempts.onlyInMemory()) {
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
    this.activeOrder.track(id, order);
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
    if (error.kind === 'privacy-outdated') {
      // O aceite valia para a versão que saiu do ar.
      this.model.update((model) => ({ ...model, accept_terms: false }));
      this.form.accept_terms().reset();
    }
    const mapped = mapServerErrors(this.form, error.fieldErrors);
    // O cartão e o aceite apagados acima não são campos que o convidado esqueceu de preencher.
    this.showErrors.set(mapped.length > 0);
    if (mapped.length === 0 || mapped.length < error.fieldErrors.length) {
      this.failure.set(toFailure(error, attempt, method));
    }
    return mapped;
  }

  private buildOrder(): OrderRequest {
    this.syncDraft();
    return {
      ...this.draft.toPublicFields(),
      privacy_version: PRIVACY_VERSION,
      expected_total: this.draft.total(),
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
      return `O valor mínimo para pagamento é ${formatBrl(floor)}. Faltam ${formatBrl(cents(floor - total))}.`;
    }
    const { max_order_total: limit } = catalog.limits;
    return total > limit
      ? `O valor máximo por pedido é ${formatBrl(limit)}. Para um valor maior, faça mais de um pedido.`
      : null;
  }
}
