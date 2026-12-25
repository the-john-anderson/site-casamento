import { Component, computed, input } from '@angular/core';

/** Traço liso em grade de 24: a área de pagamento não usa os desenhos pixelados do jogo. */
const PATHS = {
  alert: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm-1 5v7h2V7Zm0 9v2h2v-2Z',
  card: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm0 2v1h16V7Zm0 4v6h16v-6Zm2 2.5h5V15H6Z',
  check: 'M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6L20.1 8.4 18.7 7Z',
  clock:
    'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-1 3h2v4.6l3.2 3.2-1.4 1.4L11 12.4Z',
  copy: 'M8 3h10a2 2 0 0 1 2 2v11h-2V5H8ZM5 7h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm0 2v10h9V9Z',
  lock: 'M7 10V8a5 5 0 0 1 10 0v2h1a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm2 0h6V8a3 3 0 0 0-6 0Z',
  qr: 'M3 3h7v7H3Zm2 2v3h3V5Zm9-2h7v7h-7Zm2 2v3h3V5ZM3 14h7v7H3Zm2 2v3h3v-3Zm9-2h2.5v2.5H14Zm4.5 0H21v2.5h-2.5Zm-2.2 2.3h2.4v2.4h-2.4ZM14 18.5h2.5V21H14Zm4.5 0H21V21h-2.5Z',
  refund: 'M9 4 3.5 9.5 9 15v-4h5a3.5 3.5 0 0 1 0 7H7v2h7a5.5 5.5 0 0 0 0-11H9Z',
} as const;

export type PayIconName = keyof typeof PATHS;

/** Ícone decorativo da área de pagamento. O nome acessível vem do texto ao lado. */
@Component({
  selector: 'app-pay-icon',
  template: `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path [attr.d]="path()" fill="currentColor" fill-rule="evenodd" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      flex: none;
      width: var(--icon-size, 1.5rem);
      height: var(--icon-size, 1.5rem);
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
    }
  `,
})
export class PayIcon {
  readonly name = input.required<PayIconName>();
  protected readonly path = computed(() => PATHS[this.name()]);
}
