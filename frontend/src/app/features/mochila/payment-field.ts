import {
  booleanAttribute,
  Component,
  computed,
  type ElementRef,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';
import { type FormValueControl, type ValidationError } from '@angular/forms/signals';

import { uniqueId } from '../../shared/ui/unique-id';

export type PaymentInputMode = 'text' | 'numeric' | 'email' | 'tel';

/**
 * Campo da área de pagamento, sempre com Signal Forms: `<app-payment-field label="CPF" [formField]="..." />`.
 * O que vier marcado com `fieldSuffix` fica dentro da caixa, à direita. A dica vem antes do campo,
 * onde o teclado do celular e o preenchimento automático não a cobrem.
 */
@Component({
  selector: 'app-payment-field',
  template: `
    <label [attr.for]="id">{{ label() }}</label>
    @if (hint()) {
      <p class="hint" [id]="id + '-dica'">{{ hint() }}</p>
    }
    <div class="box" [class.invalid]="hasError()">
      <input
        #control
        spellcheck="false"
        autocorrect="off"
        [id]="id"
        [name]="name()"
        [type]="inputMode() === 'email' || inputMode() === 'tel' ? inputMode() : 'text'"
        [value]="value()"
        [required]="required()"
        [attr.inputmode]="inputMode()"
        [attr.autocapitalize]="inputMode() === 'text' ? 'words' : 'none'"
        [attr.autocomplete]="autocomplete()"
        [attr.enterkeyhint]="last() ? 'done' : 'next'"
        [attr.aria-invalid]="hasError()"
        [attr.aria-describedby]="describedBy()"
        (input)="onInput($event)"
        (blur)="touch.emit()"
      />
      <ng-content select="[fieldSuffix]" />
    </div>
    @if (message(); as text) {
      <p class="error" [id]="id + '-erro'">{{ text }}</p>
    }
  `,
  styleUrl: './payment-field.css',
})
export class PaymentField implements FormValueControl<string> {
  readonly value = model('');
  readonly label = input.required<string>();
  readonly hint = input('');
  readonly inputMode = input<PaymentInputMode>('text');
  readonly autocomplete = input('off');
  /** Último campo do formulário: a tecla do celular diz "OK" em vez de "Próximo". */
  readonly last = input(false, { transform: booleanAttribute });

  readonly name = input('');
  readonly required = input(false, { transform: booleanAttribute });
  readonly touched = input(false, { transform: booleanAttribute });
  readonly errors = input<readonly ValidationError.WithOptionalFieldTree[]>([]);
  readonly touch = output();

  private readonly control = viewChild.required<ElementRef<HTMLInputElement>>('control');
  protected readonly id = uniqueId('pagamento');
  protected readonly message = computed(() =>
    this.touched() ? (this.errors().find((error) => error.message)?.message ?? null) : null,
  );
  protected readonly hasError = computed(() => this.message() !== null);
  protected readonly describedBy = computed(
    () =>
      [this.message() && `${this.id}-erro`, this.hint() && `${this.id}-dica`]
        .filter(Boolean)
        .join(' ') || null,
  );

  focus(options?: FocusOptions): void {
    this.control().nativeElement.focus(options);
  }

  protected onInput(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.value.set(event.target.value);
    }
  }
}
