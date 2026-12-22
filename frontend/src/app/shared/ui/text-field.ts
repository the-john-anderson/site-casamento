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

import { uniqueId } from './unique-id';

export type TextFieldType = 'text' | 'email' | 'tel' | 'password' | 'search';
export type TextFieldInputMode = 'text' | 'numeric' | 'decimal' | 'email' | 'tel' | 'search';

const COUNTER_WARNING = 20;

/**
 * Campo de texto (ou textarea com `multiline`) com label, dica, erro e contador ligados por ARIA.
 *
 * - Com Signal Forms: `<pm-text-field label="Apelido" [formField]="form.nickname" />`; o erro aparece
 *   depois que o campo é tocado. `required`, `maxLength` e `disabled` vêm do schema do form (o
 *   Angular proíbe repeti-los no template).
 * - Solto: `<pm-text-field label="Valor" [(value)]="text" [error]="problem()" />`; `error` aparece
 *   sempre e ganha dos erros do formulário (use para erros vindos do servidor).
 *
 * O contador conta caracteres como o backend (code points), e passar do limite não corta o texto.
 */
@Component({
  selector: 'pm-text-field',
  templateUrl: './text-field.html',
  styleUrl: './text-field.css',
})
export class TextField implements FormValueControl<string> {
  readonly value = model('');
  readonly label = input.required<string>();
  readonly hint = input('');
  readonly error = input<string | null>(null);
  readonly multiline = input(false, { transform: booleanAttribute });
  readonly rows = input(4);
  readonly type = input<TextFieldType>('text');
  readonly inputMode = input<TextFieldInputMode>('text');
  readonly autocomplete = input('off');
  readonly placeholder = input('');
  /** Texto fixo antes do valor, como `R$`. */
  readonly prefix = input('');
  /** Liga o contador. */
  readonly maxLength = input<number | undefined>(undefined);

  readonly name = input('');
  readonly required = input(false, { transform: booleanAttribute });
  readonly disabled = input(false, { transform: booleanAttribute });
  readonly touched = input(false, { transform: booleanAttribute });
  readonly errors = input<readonly ValidationError.WithOptionalFieldTree[]>([]);
  readonly touch = output();

  private readonly control =
    viewChild<ElementRef<HTMLInputElement | HTMLTextAreaElement>>('control');
  protected readonly id = uniqueId('campo');
  protected readonly length = computed(() => Array.from(this.value()).length);
  protected readonly remaining = computed(() => {
    const max = this.maxLength();
    return max === undefined ? null : max - this.length();
  });
  protected readonly counterMessage = computed(() => {
    const remaining = this.remaining();
    if (remaining === null || remaining > COUNTER_WARNING) {
      return '';
    }
    return remaining >= 0
      ? `Restam ${remaining} caracteres.`
      : `Passou ${-remaining} caracteres do limite.`;
  });
  protected readonly message = computed(
    () =>
      this.error() ??
      (this.touched() ? (this.errors().find((error) => error.message)?.message ?? null) : null),
  );
  protected readonly hasError = computed(
    () => this.message() !== null || (this.touched() && this.errors().length > 0),
  );
  protected readonly describedBy = computed(() => {
    const ids = [
      this.message() === null ? null : `${this.id}-erro`,
      this.hint() ? `${this.id}-dica` : null,
    ].filter((id) => id !== null);
    return ids.length > 0 ? ids.join(' ') : null;
  });

  focus(options?: FocusOptions): void {
    this.control()?.nativeElement.focus(options);
  }

  protected onInput(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      this.value.set(target.value);
    }
  }
}
