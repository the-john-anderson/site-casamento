import {
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  type ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';

import { type PixCharge } from '../../core/api/models';
import { type Cents } from '../../core/money/money';
import { BrlPipe } from '../../core/money/brl.pipe';
import { Button, Icon } from '../../shared';
import { pixDeadline } from './pix-deadline';

const CLOCK_MS = 30_000;
const COPIED_MS = 4000;

@Component({
  selector: 'app-pix-payment',
  imports: [BrlPipe, Button, Icon],
  template: `
    <div class="qr">
      <img [src]="qrUrl()" alt="QR Code do Pix" width="232" height="232" />
    </div>
    <div class="how">
      <p class="value">{{ total() | brl }}</p>
      @if (deadline(); as text) {
        <p>Vale até {{ text }}.</p>
      } @else {
        <p class="late">
          O prazo deste Pix passou. Se você já pagou, espere só um pouco: a confirmação ainda pode
          chegar.
        </p>
      }
      <ol>
        <li>Abra o app do seu banco e escolha Pix.</li>
        <li>Leia o QR Code ou cole o código abaixo.</li>
        <li>Volte aqui. Esta tela percebe o pagamento sozinha.</li>
      </ol>
      <label for="pix-code">Pix copia e cola</label>
      <input
        #code
        id="pix-code"
        type="text"
        readonly
        data-testid="pix-code"
        [value]="pix().copy_paste"
        (focus)="code.select()"
      />
      <button pmButton type="button" size="lg" (click)="copy()">
        <pm-icon [name]="copied() ? 'check' : 'copy'" />
        {{ copied() ? 'Copiado!' : 'Copiar código' }}
      </button>
      <p class="help" role="status">{{ copyMessage() }}</p>
    </div>
  `,
  styleUrl: './pix-payment.css',
})
export class PixPayment {
  readonly pix = input.required<PixCharge>();
  readonly total = input.required<Cents>();

  protected readonly qrUrl = computed(() => `data:image/png;base64,${this.pix().qr_code_base64}`);
  private readonly now = signal(Date.now());
  protected readonly deadline = computed(() => pixDeadline(this.pix().expires_at, this.now()));
  protected readonly copied = signal(false);
  protected readonly copyMessage = signal('');

  private readonly code = viewChild.required<ElementRef<HTMLInputElement>>('code');
  private readonly navigator = inject(DOCUMENT).defaultView?.navigator;
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const clock = setInterval(() => {
      this.now.set(Date.now());
    }, CLOCK_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(clock);
      this.clearTimer();
    });
  }

  protected async copy(): Promise<void> {
    this.clearTimer();
    try {
      if (!this.navigator) {
        throw new Error('Sem navigator');
      }
      await this.navigator.clipboard.writeText(this.pix().copy_paste);
      this.copied.set(true);
      this.copyMessage.set('Código copiado. Agora é só colar no app do banco.');
      this.copiedTimer = setTimeout(() => {
        this.copied.set(false);
      }, COPIED_MS);
    } catch {
      // Sem permissão ou fora de HTTPS: deixa selecionado para copiar à mão.
      this.copied.set(false);
      this.code().nativeElement.focus();
      this.copyMessage.set('O navegador não deixou copiar. O código está selecionado: copie daí.');
    }
  }

  private clearTimer(): void {
    if (this.copiedTimer !== null) {
      clearTimeout(this.copiedTimer);
      this.copiedTimer = null;
    }
  }
}
