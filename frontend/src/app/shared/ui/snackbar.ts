import {
  afterNextRender,
  afterRenderEffect,
  Component,
  DOCUMENT,
  type ElementRef,
  inject,
  Injector,
  Service,
  signal,
  viewChild,
} from '@angular/core';

import { Button } from './button';
import { IconButton } from './icon-button';

export type SnackbarTone = 'info' | 'success' | 'error';

export interface SnackbarOptions {
  readonly tone?: SnackbarTone;
  readonly action?: { readonly label: string; readonly run: () => void };
  /** `null` mantém até o convidado fechar. Padrão: 5 s; erro, 10 s; com ação, 20 s. */
  readonly durationMs?: number | null;
}

interface SnackbarMessage {
  readonly id: number;
  readonly text: string;
  readonly tone: SnackbarTone;
  readonly action: SnackbarOptions['action'] | null;
}

const SHORT_MS = 5000;
const ERROR_MS = 10_000;
/** Dá tempo de chegar até o botão pelo teclado. */
const ACTION_MS = 20_000;

/** Avisos curtos: `inject(Snackbar).show('Foi para a Mochila!', { tone: 'success' })`. */
@Service()
export class Snackbar {
  private readonly messageState = signal<SnackbarMessage | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private duration: number | null = null;
  private nextId = 1;
  /** Um aviso por vez: o novo substitui o anterior. */
  readonly message = this.messageState.asReadonly();

  show(text: string, options: SnackbarOptions = {}): void {
    this.dismiss();
    const tone = options.tone ?? 'info';
    this.messageState.set({ id: this.nextId++, text, tone, action: options.action ?? null });
    const usual = options.action ? ACTION_MS : tone === 'error' ? ERROR_MS : SHORT_MS;
    this.duration = options.durationMs === undefined ? usual : options.durationMs;
    this.release();
  }

  dismiss(): void {
    this.hold();
    this.messageState.set(null);
  }

  /** O aviso não some enquanto o convidado está nele. */
  hold(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** O convidado saiu do aviso: o tempo recomeça inteiro. */
  release(): void {
    this.hold();
    if (this.messageState() !== null && this.duration !== null) {
      this.timer = setTimeout(() => {
        this.dismiss();
      }, this.duration);
    }
  }
}

/**
 * Região de avisos do app shell, logo abaixo das pílulas do topo: no pé da tela cobriria ações.
 * Sobre um `<dialog>` modal o aviso aparece, mas fica inerte e não é lido: dentro de diálogos mostre
 * o erro no próprio campo. As duas live regions existem desde o início para serem lidas.
 */
@Component({
  selector: 'pm-snackbar-region',
  imports: [Button, IconButton],
  template: `
    <div #region class="region" popover="manual">
      @if (snackbar.message(); as message) {
        <div
          class="bar"
          [attr.data-tone]="message.tone"
          (focusin)="enter($event)"
          (focusout)="snackbar.release()"
          (pointerenter)="snackbar.hold()"
          (pointerleave)="snackbar.release()"
        >
          <p aria-hidden="true">{{ message.text }}</p>
          @if (message.action; as action) {
            <button pmButton type="button" variant="outlined" (click)="leave(action.run)">
              {{ action.label }}
            </button>
          }
          <button pmIconButton type="button" icon="close" (click)="leave()">Fechar aviso</button>
        </div>
      }
    </div>
    <p class="sr-only" role="status">{{ textFor(false) }}</p>
    <p class="sr-only" role="alert">{{ textFor(true) }}</p>
  `,
  styles: `
    @layer components {
      .region {
        position: fixed;
        inset: calc(var(--pm-pills-row) + 0.5rem) 0 auto;
        width: min(34rem, calc(100vw - 2rem));
        margin: 0 auto;
        padding: 0 0 0.5rem;
        overflow: visible;
        border: 0;
        background: transparent;
      }
      .bar {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.5rem 0.5rem 0.5rem 1.25rem;
        border: 3px solid var(--pm-ink);
        border-radius: var(--shape-button);
        background: var(--md-surface-container-highest);
        color: var(--md-on-surface);
        box-shadow: var(--elevation-3);
        animation: enter var(--motion-spatial);
      }
      .bar[data-tone='success'] {
        background: var(--md-secondary-container);
        color: var(--md-on-secondary-container);
      }
      .bar[data-tone='error'] {
        background: var(--md-error-container);
        color: var(--md-on-error-container);
      }
      p {
        flex: 1;
        min-width: 0;
      }
      @keyframes enter {
        from {
          transform: translateY(-150%);
        }
      }
    }
  `,
})
export class SnackbarRegion {
  protected readonly snackbar = inject(Snackbar);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly region = viewChild.required<ElementRef<HTMLElement>>('region');
  /** Quem tinha o foco antes de o convidado entrar no aviso. */
  private cameFrom: HTMLElement | null = null;

  constructor() {
    // Popover põe o aviso na top layer, acima até de um <dialog> aberto.
    afterRenderEffect(() => {
      const element = this.region().nativeElement;
      const visible = this.snackbar.message() !== null;
      if (typeof element.showPopover === 'function') {
        element.hidePopover();
        if (visible) {
          element.showPopover();
        }
      }
    });
  }

  protected textFor(urgent: boolean): string {
    const message = this.snackbar.message();
    return message && (message.tone === 'error') === urgent ? message.text : '';
  }

  protected enter({ relatedTarget }: FocusEvent): void {
    this.snackbar.hold();
    if (
      relatedTarget instanceof HTMLElement &&
      !this.region().nativeElement.contains(relatedTarget)
    ) {
      this.cameFrom = relatedTarget;
    }
  }

  /** O botão some junto com o aviso: devolve o foco, a menos que a ação já tenha cuidado dele. */
  protected leave(run?: () => void): void {
    const { cameFrom } = this;
    this.cameFrom = null;
    this.snackbar.dismiss();
    run?.();
    afterNextRender(
      () => {
        if (this.document.activeElement === this.document.body && cameFrom?.isConnected) {
          cameFrom.focus({ preventScroll: true });
        }
      },
      { injector: this.injector },
    );
  }
}
