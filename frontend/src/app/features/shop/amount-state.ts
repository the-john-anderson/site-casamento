import { computed, signal } from '@angular/core';

import { type CatalogItem } from '../../core/api/models';
import {
  amountFromPercent,
  type Cents,
  formatBrl,
  formatBrlNumber,
  isOverkill,
  parseBrlInput,
  percentFromAmount,
} from '../../core/money/money';

type Captioned = Pick<CatalogItem, 'price' | 'captions' | 'overkill_caption'>;

const WAITING_CAPTION = 'O vendedor espera, de lápis na mão. Quanto vai ser?';

/** Vale a maior faixa que não passa do percentual; acima do preço cheio, a piada secreta. */
export function captionFor(item: Captioned, amount: Cents): string {
  if (isOverkill(item.price, amount)) {
    return item.overkill_caption;
  }
  const percent = percentFromAmount(item.price, amount);
  return item.captions.findLast((caption) => caption.min_percent <= percent)?.text ?? '';
}

/**
 * Slider, chips e campo digitável do mesmo presente. O valor em centavos é a única verdade; o
 * slider mostra o percentual dele (parado em 100 no Overkill) e o texto fica como foi digitado.
 */
export class AmountState {
  private readonly amountState = signal<Cents>(0 as Cents);
  private readonly textState = signal('');
  private readonly unreadable = signal(false);
  private readonly showUnreadable = signal(false);

  readonly amount = this.amountState.asReadonly();
  readonly text = this.textState.asReadonly();
  /** `null` enquanto o texto não é um valor: o percentual do valor anterior enganaria. */
  readonly percent = computed(() =>
    this.unreadable() ? null : percentFromAmount(this.item.price, this.amount()),
  );
  readonly sliderValue = computed(() => Math.min(100, this.percent() ?? 1));
  readonly overkill = computed(
    () => !this.unreadable() && isOverkill(this.item.price, this.amount()),
  );
  readonly caption = computed(() =>
    this.unreadable() ? WAITING_CAPTION : captionFor(this.item, this.amount()),
  );
  readonly description = computed(() => {
    if (this.unreadable()) {
      return `Sem valor. ${this.caption()}`;
    }
    const share = this.overkill() ? 'acima do preço cheio' : `${this.percent()}% do presente`;
    return `${formatBrl(this.amount())}, ${share}. ${this.caption()}`;
  });

  readonly valid = computed(() => !this.unreadable() && this.amount() <= this.maxAmount);
  /** Texto pela metade só vira erro depois de sair do campo ou tentar confirmar. */
  readonly error = computed(() => {
    if (this.unreadable()) {
      return this.showUnreadable() ? 'Digite um valor em reais, como 50 ou 1.234,56.' : null;
    }
    return this.amount() > this.maxAmount
      ? `Haja amor! O máximo por pedido é ${formatBrl(this.maxAmount)}.`
      : null;
  });

  constructor(
    private readonly item: Captioned,
    initial: Cents,
    private readonly maxAmount: Cents,
  ) {
    this.setAmount(initial);
  }

  setPercent(percent: number): void {
    this.setAmount(amountFromPercent(this.item.price, percent));
  }

  isAtPercent(percent: number): boolean {
    return !this.unreadable() && this.amount() === amountFromPercent(this.item.price, percent);
  }

  type(text: string): void {
    if (text === this.text()) {
      return;
    }
    this.textState.set(text);
    const amount = parseBrlInput(text);
    if (amount === null || amount === 0) {
      this.unreadable.set(true);
      return;
    }
    this.unreadable.set(false);
    this.showUnreadable.set(false);
    this.amountState.set(amount);
  }

  /** Ao sair do campo: arruma o texto ("50" vira "50,00") ou mostra o erro. */
  commitText(): void {
    if (this.unreadable()) {
      this.showUnreadable.set(true);
    } else {
      this.textState.set(formatBrlNumber(this.amount()));
    }
  }

  private setAmount(amount: Cents): void {
    this.amountState.set(amount);
    this.textState.set(formatBrlNumber(amount));
    this.unreadable.set(false);
    this.showUnreadable.set(false);
  }
}
