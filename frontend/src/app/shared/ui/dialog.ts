import {
  afterRenderEffect,
  booleanAttribute,
  Component,
  type ElementRef,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';

import { IconButton } from './icon-button';
import { uniqueId } from './unique-id';

/**
 * Janela modal sobre `<dialog>`: o navegador prende o foco, deixa o fundo inerte e devolve o foco
 * a quem abriu.
 *
 * ```html
 * <pm-dialog heading="Sofá" variant="sheet" [(open)]="aberto">
 *   conteúdo
 *   <button pmDialogActions pmButton type="button">Pôr na Mochila</button>
 * </pm-dialog>
 * ```
 * `sheet` sobe do rodapé no celular e vira diálogo central a partir de 640px.
 */
@Component({
  selector: 'pm-dialog',
  imports: [IconButton],
  templateUrl: './dialog.html',
  styleUrl: './dialog.css',
})
export class Dialog {
  readonly open = model(false);
  readonly heading = input.required<string>();
  readonly variant = input<'dialog' | 'sheet'>('dialog');
  /** `false` tira o X e ignora Esc e toque fora: só fecha por código. */
  readonly dismissible = input(true, { transform: booleanAttribute });
  readonly closed = output();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly headingId = uniqueId('dialogo');

  constructor() {
    afterRenderEffect(() => {
      const element = this.dialog().nativeElement;
      if (this.open() && !element.open) {
        element.showModal();
      } else if (!this.open() && element.open) {
        element.close();
      }
    });
  }

  protected onCancel(event: Event): void {
    if (event.target === event.currentTarget && !this.dismissible()) {
      event.preventDefault();
    }
  }

  /** `close` também sobe de um `<dialog>` aninhado no conteúdo: só vale o nosso. */
  protected onClose(event: Event): void {
    if (event.target === event.currentTarget) {
      this.open.set(false);
      this.closed.emit();
    }
  }

  /** O alvo só é o próprio `<dialog>` no backdrop, porque o painel cobre a área toda. */
  protected onBackdrop(event: Event): void {
    if (event.target === event.currentTarget && this.dismissible()) {
      this.open.set(false);
    }
  }
}
