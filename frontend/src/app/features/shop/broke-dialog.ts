import {
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  type ElementRef,
  inject,
  linkedSignal,
  model,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { type Catalog, type CatalogItem } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { BrlPipe } from '../../core/money/brl.pipe';
import {
  type Cents,
  formatBrl,
  formatBrlNumber,
  parseBrlInput,
  ZERO,
} from '../../core/money/money';
import { CatalogStore } from '../../core/state/catalog.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { Button, Chip, Dialog, Icon, Motion, Sprite, TextField } from '../../shared';
import { uniqueId } from '../../shared/ui/unique-id';
import { cheapestItems } from './cheapest';
import { OWN_SOUNDS } from '../../core/audio/own-sounds';

/** Velocidade de caixa de diálogo retrô (~55 caracteres por segundo). */
const CHAR_INTERVAL_MS = 18;

interface BrokeSession {
  readonly candidates: readonly CatalogItem[];
  readonly minCharge: Cents;
  readonly maxOrderTotal: Cents;
  readonly commonMessagePrice: Cents | null;
}

function buildSpeech(commonMessagePrice: Cents | null): string {
  const muralNote =
    commonMessagePrice === null
      ? ''
      : ` (e por mais ${formatBrl(commonMessagePrice)} ainda deixa seu recado no mural)`;
  return (
    'Relaxa, guerreiro do fim do mês! A fatura do cartão já derrubou heróis mais fortes. ' +
    `Liberamos o presente mais barato da loja no valor mínimo aceito pelo banco — você participa${muralNote} ` +
    'e sai com mais moral que o amigo rico que promete e esquece do Pix.'
  );
}

function createSession(catalog: Catalog): BrokeSession | null {
  const candidates = cheapestItems(catalog);
  if (candidates.length === 0) {
    return null;
  }
  const commonTier = catalog.immortal_tiers.find((tier) => tier.id === 'common');
  return {
    candidates,
    minCharge: catalog.payment.min_charge,
    maxOrderTotal: catalog.limits.max_order_total,
    commonMessagePrice: commonTier?.price ?? null,
  };
}

/**
 * Diálogo estilo RPG do modo "Tô sem dinheiro": já escolhe o item mais barato no piso do gateway
 * e coloca na Mochila em um clique levando direto para o checkout.
 */
@Component({
  selector: 'app-broke-dialog',
  imports: [BrlPipe, Button, Chip, Dialog, Icon, RouterLink, Sprite, TextField],
  viewProviders: [OWN_SOUNDS],
  templateUrl: './broke-dialog.html',
  styleUrl: './broke-dialog.css',
})
export class BrokeDialog {
  readonly open = model(false);

  private readonly catalog = inject(CatalogStore);
  private readonly mochila = inject(MochilaStore);
  private readonly audio = inject(AudioService);
  private readonly motion = inject(Motion);
  private readonly router = inject(Router);
  private readonly speechBox = viewChild<ElementRef<HTMLElement>>('speechBox');
  private readonly typed = viewChild<ElementRef<HTMLElement>>('typed');
  private readonly field = viewChild(TextField);
  protected readonly speechId = uniqueId('fala');

  private rafId: number | null = null;
  private fullSpeech = '';

  /** Recria a sessão a cada abertura, mantendo a última durante a transição de saída. */
  protected readonly session = linkedSignal<boolean, BrokeSession | null>({
    source: () => this.open(),
    computation: (isOpen, previous) => {
      if (!isOpen) {
        return previous?.value ?? null;
      }
      const data = untracked(() => this.catalog.catalog());
      return data ? createSession(data) : null;
    },
  });

  protected readonly selectedIndex = linkedSignal({
    source: this.session,
    computation: () => 0,
  });

  protected readonly text = linkedSignal({
    source: this.session,
    computation: (current) => (current ? formatBrlNumber(current.minCharge) : ''),
  });

  protected readonly showError = linkedSignal({
    source: this.session,
    computation: () => false,
  });

  protected readonly bagProblem = linkedSignal({
    source: this.session,
    computation: () => '',
  });

  protected readonly bagFull = linkedSignal({
    source: this.session,
    computation: () => false,
  });

  protected readonly selectedItem = computed(() => {
    const current = this.session();
    if (!current) {
      return null;
    }
    return current.candidates[this.selectedIndex()] ?? current.candidates[0] ?? null;
  });

  protected readonly speech = computed(() => {
    const current = this.session();
    return current ? buildSpeech(current.commonMessagePrice) : '';
  });

  protected readonly parsedAmount = computed<Cents | null>(() => {
    const amount = parseBrlInput(this.text());
    return amount === null || amount === ZERO ? null : amount;
  });

  protected readonly existingAmount = computed<Cents | null>(() => {
    const item = this.selectedItem();
    return item ? this.mochila.amountOf(item.id) : null;
  });

  protected readonly upgraded = computed(() => {
    const current = this.session();
    const amount = this.parsedAmount();
    return current !== null && amount !== null && amount > current.minCharge;
  });

  protected readonly fieldError = computed<string | null>(() => {
    const current = this.session();
    if (!current) {
      return null;
    }
    const amount = this.parsedAmount();
    if (amount === null) {
      return this.showError()
        ? `Digite um valor em reais, a partir de ${formatBrl(current.minCharge)}.`
        : null;
    }
    if (amount > current.maxOrderTotal) {
      return `Haja amor! O máximo por pedido é ${formatBrl(current.maxOrderTotal)}.`;
    }
    if (amount < current.minCharge) {
      return this.showError()
        ? `O banco não aceita menos que ${formatBrl(current.minCharge)}. Arredonde até o piso mínimo!`
        : null;
    }
    return null;
  });

  constructor() {
    let boundBox: HTMLElement | null = null;
    const onBoxClick = (): void => {
      this.finishTypewriter();
    };

    afterRenderEffect(() => {
      const box = this.speechBox()?.nativeElement ?? null;
      if (box !== boundBox) {
        boundBox?.removeEventListener('click', onBoxClick);
        // Clicar na caixa de fala completa o texto na hora, como nos RPGs clássicos.
        box?.addEventListener('click', onBoxClick);
        boundBox = box;
      }
      const isOpen = this.open();
      const text = this.speech();
      const target = this.typed()?.nativeElement ?? null;
      this.stopTypewriter();
      if (!isOpen || !target || !text) {
        return;
      }
      this.fullSpeech = text;
      if (this.motion.reduced() || typeof requestAnimationFrame === 'undefined') {
        target.textContent = text;
        target.removeAttribute('data-typing');
        return;
      }
      this.runTypewriter(target, text);
    });

    inject(DestroyRef).onDestroy(() => {
      this.stopTypewriter();
      boundBox?.removeEventListener('click', onBoxClick);
    });
  }

  protected selectCandidate(index: number): void {
    this.audio.play('click');
    this.selectedIndex.set(index);
    this.bagProblem.set('');
    this.bagFull.set(false);
  }

  protected onType(value: string): void {
    this.text.set(value);
    this.bagProblem.set('');
    this.bagFull.set(false);
  }

  protected onBlur(): void {
    const current = this.session();
    const amount = this.parsedAmount();
    if (!current || amount === null || amount < current.minCharge) {
      this.showError.set(true);
      return;
    }
    this.showError.set(false);
    this.text.set(formatBrlNumber(amount));
  }

  /** Agora não, X, Esc ou toque fora. */
  protected dismiss(): void {
    this.audio.play('back');
    this.open.set(false);
  }

  protected goToBag(): void {
    this.audio.play('click');
    this.open.set(false);
  }

  protected confirm(): void {
    const current = this.session();
    const item = this.selectedItem();
    if (!current || !item) {
      return;
    }
    const amount = this.parsedAmount();
    if (amount === null || amount < current.minCharge || amount > current.maxOrderTotal) {
      this.showError.set(true);
      // O leitor de tela diz o rótulo e o erro do campo.
      this.field()?.focus();
      return;
    }
    this.text.set(formatBrlNumber(amount));
    this.showError.set(false);
    const result = this.mochila.put(item.id, amount);
    if (result === 'full') {
      this.bagFull.set(true);
      this.bagProblem.set(
        'A Mochila encheu! Tire um presente por lá ou feche esse pedido primeiro.',
      );
      return;
    }
    if (result === 'over-limit') {
      this.bagFull.set(false);
      this.bagProblem.set(
        `Com este valor a Mochila passa do máximo por pedido (${formatBrl(current.maxOrderTotal)}). Diminua um pouco.`,
      );
      return;
    }
    this.bagFull.set(false);
    this.bagProblem.set('');
    this.audio.play('add-to-bag');
    this.open.set(false);
    void this.router.navigateByUrl('/mochila');
  }

  private runTypewriter(target: HTMLElement, text: string): void {
    const chars = Array.from(text);
    let shown = 0;
    let startedAt: number | null = null;
    target.textContent = '';
    target.setAttribute('data-typing', '');

    const step = (now: number): void => {
      startedAt ??= now;
      const next = Math.min(chars.length, Math.floor((now - startedAt) / CHAR_INTERVAL_MS) + 1);
      if (next !== shown) {
        shown = next;
        target.textContent = chars.slice(0, shown).join('');
      }
      if (shown < chars.length) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.rafId = null;
        target.removeAttribute('data-typing');
      }
    };

    this.rafId = requestAnimationFrame(step);
  }

  private finishTypewriter(): void {
    if (this.rafId === null) {
      return;
    }
    this.stopTypewriter();
    const target = this.typed()?.nativeElement;
    if (target) {
      target.textContent = this.fullSpeech;
      target.removeAttribute('data-typing');
    }
  }

  private stopTypewriter(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
