import {
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  model,
  output,
  untracked,
  viewChild,
} from '@angular/core';

import { type CatalogItem } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { amountFromPercent } from '../../core/money/money';
import { CatalogStore } from '../../core/state/catalog.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { Button, Dialog, Icon } from '../../shared';
import { AmountPicker } from './amount-picker';
import { AmountState } from './amount-state';
import { OWN_SOUNDS } from '../../core/audio/own-sounds';

export interface ItemPlaced {
  readonly item: CatalogItem;
  readonly updated: boolean;
}

interface Session {
  readonly item: CatalogItem;
  readonly amount: AmountState;
  readonly inBag: boolean;
}

/** Escolha do valor de um item. Serve à lojinha e à edição de linhas da Mochila. */
@Component({
  selector: 'app-item-dialog',
  imports: [AmountPicker, Button, Dialog, Icon],
  viewProviders: [OWN_SOUNDS],
  template: `
    <pm-dialog
      variant="sheet"
      [heading]="session()?.item?.name ?? ''"
      [open]="open()"
      (openChange)="dismiss()"
    >
      @if (session(); as current) {
        <app-amount-picker [item]="current.item" [state]="current.amount" [chips]="chips()" />
      }
      <div pmDialogActions class="actions">
        @if (problem()) {
          <p class="problem" role="alert">{{ problem() }}</p>
        }
        <button pmButton type="button" size="lg" data-testid="confirm-item" (click)="confirm()">
          <pm-icon name="bag" />
          @if (session()?.inBag) {
            Salvar na Mochila
          } @else {
            Pôr na Mochila
          }
        </button>
      </div>
    </pm-dialog>
  `,
  styles: `
    .actions {
      display: grid;
      flex: 1;
      gap: 0.75rem;
    }
    .problem {
      color: var(--md-error);
      font-weight: 600;
    }
    @media (height < 30rem) {
      .actions button {
        min-height: 3rem;
        padding-block: 0.375rem;
      }
    }
  `,
})
export class ItemDialog {
  readonly item = input.required<CatalogItem | null>();
  readonly open = model(false);
  readonly placed = output<ItemPlaced>();

  private readonly catalog = inject(CatalogStore);
  private readonly mochila = inject(MochilaStore);
  private readonly audio = inject(AudioService);
  private readonly picker = viewChild(AmountPicker);

  protected readonly chips = computed(() => this.catalog.catalog()?.chips ?? []);
  /** Uma escolha nova a cada abertura; ao fechar, a última fica para a animação de saída. */
  protected readonly session = linkedSignal<CatalogItem | null, Session | null>({
    source: () => (this.open() ? this.item() : null),
    computation: (item, previous) =>
      item ? untracked(() => this.startSession(item)) : (previous?.value ?? null),
  });
  protected readonly problem = linkedSignal({ source: this.session, computation: () => '' });

  /** Só dispara quando o convidado fecha (X, Esc ou toque fora), nunca depois de confirmar. */
  protected dismiss(): void {
    this.audio.play('back');
    this.open.set(false);
  }

  protected confirm(): void {
    const session = this.session();
    if (!session) {
      return;
    }
    session.amount.commitText();
    if (!session.amount.valid()) {
      this.picker()?.focusAmount();
      return;
    }
    const { item, amount } = session;
    const result = this.mochila.put(item.id, amount.amount());
    if (result === 'full') {
      this.problem.set('A Mochila encheu. Tire um presente ou feche este pedido primeiro.');
      return;
    }
    if (result === 'over-limit') {
      this.problem.set('Com este valor a Mochila passa do máximo por pedido. Diminua um pouco.');
      return;
    }
    this.audio.play('add-to-bag');
    this.open.set(false);
    this.placed.emit({ item, updated: result === 'updated' });
  }

  private startSession(item: CatalogItem): Session {
    const catalog = this.catalog.catalog();
    const inBag = this.mochila.amountOf(item.id);
    const initial = inBag ?? amountFromPercent(item.price, catalog?.default_percent ?? 100);
    return {
      item,
      inBag: inBag !== null,
      amount: new AmountState(item, initial, catalog?.limits.max_order_total ?? initial),
    };
  }
}
