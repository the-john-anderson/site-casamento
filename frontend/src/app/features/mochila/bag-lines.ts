import { Component, inject, signal } from '@angular/core';

import { type CatalogItem } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { OWN_SOUNDS } from '../../core/audio/own-sounds';
import { BrlPipe } from '../../core/money/brl.pipe';
import { MochilaStore, type MochilaEntry } from '../../core/state/mochila.store';
import { Button, IconButton, Snackbar, Sprite } from '../../shared';
import { ItemDialog } from '../shop/item-dialog';
import { BagFocus, LINES_TITLE_ID } from './bag-focus';

@Component({
  selector: 'app-bag-lines',
  imports: [BrlPipe, Button, IconButton, ItemDialog, Sprite],
  viewProviders: [OWN_SOUNDS],
  template: `
    <h2 [id]="titleId" class="text-title" tabindex="-1">Presentes escolhidos</h2>
    <ul>
      @for (entry of mochila.entries(); track entry.itemId) {
        <li data-testid="bag-line">
          <span class="slot"><pm-sprite [name]="entry.item.sprite" [size]="64" /></span>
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
  protected readonly titleId = LINES_TITLE_ID;
  private readonly audio = inject(AudioService);
  private readonly snackbar = inject(Snackbar);
  private readonly focus = inject(BagFocus);

  protected edit(item: CatalogItem): void {
    this.audio.play('inspect');
    this.editing.set(item);
    this.open.set(true);
  }

  protected remove({ itemId, item, amount }: MochilaEntry): void {
    this.audio.play('back');
    this.mochila.remove(itemId);
    this.focus.toTitle();
    this.snackbar.show(`${item.name} saiu da Mochila.`, {
      action: {
        label: 'Desfazer',
        run: () => {
          this.mochila.put(itemId, amount);
          this.focus.toTitle();
        },
      },
    });
  }
}
