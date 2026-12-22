import { DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';

import { digitsOf } from './br-documents';

/**
 * `<pm-text-field [pmInputMask]="maskCpf" />`. Formata o texto antes de o campo lê-lo, por isso
 * escuta na captura, e devolve o cursor para depois do mesmo dígito.
 */
@Directive({ selector: '[pmInputMask]' })
export class InputMask {
  readonly pmInputMask = input.required<(text: string) => string>();

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const listener = (event: Event): void => {
      if (event.target instanceof HTMLInputElement) {
        this.format(event.target);
      }
    };
    host.addEventListener('input', listener, { capture: true });
    inject(DestroyRef).onDestroy(() => {
      host.removeEventListener('input', listener, { capture: true });
    });
  }

  private format(field: HTMLInputElement): void {
    const raw = field.value;
    const masked = this.pmInputMask()(raw);
    if (masked === raw) {
      return;
    }
    const caret = field.selectionStart ?? raw.length;
    field.value = masked;
    if (caret < raw.length) {
      const position = indexAfterDigits(masked, digitsOf(raw.slice(0, caret)).length);
      field.setSelectionRange(position, position);
    }
  }
}

function indexAfterDigits(text: string, count: number): number {
  let seen = 0;
  for (let index = 0; index < text.length; index++) {
    if (seen === count) {
      return index;
    }
    if (/\d/.test(text.charAt(index))) {
      seen++;
    }
  }
  return text.length;
}
