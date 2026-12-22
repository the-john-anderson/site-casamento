import { Component, type ElementRef, inject, signal, viewChild } from '@angular/core';

import { type CatalogItem } from '../../core/api/models';
import { BrlPipe } from '../../core/money/brl.pipe';
import { MochilaStore, type MochilaEntry } from '../../core/state/mochila.store';
import { Button, IconButton, Snackbar, Sprite } from '../../shared';
import { ItemDialog } from '../shop/item-dialog';

@Component({
  selector: 'app-bag-lines',
  imports: [BrlPipe, Button, IconButton, ItemDialog, Sprite],
  template: `
    <h2 #heading class="text-title" tabindex="-1">Presentes escolhidos</h2>
    <ul>
      @for (entry of mochila.entries(); track entry.itemId) {
        <li data-testid="bag-line">
          <span class="slot"><pm-sprite [file]="entry.item.sprite" [size]="64" /></span>
          <div class="what">
            <h3>{{ entry.item.name }}</h3>
            <p>
              @if (entry.overkill) {
                <strong class="overkill">Modo Patrão</strong>
              } @else if (entry.percent === 100) {
                O presente inteiro
              } @else {
                Um pedaço de {{ entry.percent }}%
              }
            </p>
          </div>
          <p class="amount">{{ entry.amount | brl }}</p>
          <div class="tools">
            <button pmButton type="button" variant="outlined" (click)="edit(entry.item)">
              Mudar<span class="sr-only"> valor: {{ entry.item.name }}</span>
            </button>
            <button pmIconButton type="button" icon="trash" (click)="remove(entry)">
              Tirar da Mochila: {{ entry.item.name }}
            </button>
          </div>
        </li>
      }
    </ul>
    <app-item-dialog [item]="editing()" [(open)]="open" />
  `,
  styleUrl: './bag-lines.css',
})
export class BagLines {
  protected readonly mochila = inject(MochilaStore);
  protected readonly editing = signal<CatalogItem | null>(null);
  protected readonly open = signal(false);
  private readonly snackbar = inject(Snackbar);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  protected edit(item: CatalogItem): void {
    this.editing.set(item);
    this.open.set(true);
  }

  protected remove({ itemId, amount }: MochilaEntry): void {
    this.mochila.remove(itemId);
    // O botão clicado some da tela: sem isto o foco voltaria para o começo da página.
    this.heading().nativeElement.focus();
    this.snackbar.show('Voltou para a prateleira.', {
      action: {
        label: 'Desfazer',
        run: () => {
          this.mochila.put(itemId, amount);
        },
      },
    });
  }
}
