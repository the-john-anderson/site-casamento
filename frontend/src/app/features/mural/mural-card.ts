import { Component, computed, inject, input } from '@angular/core';

import { type MuralEntry } from '../../core/api/models';
import { FullDatePipe, RelativeDatePipe } from '../../core/dates/dates';
import { CatalogStore } from '../../core/state/catalog.store';
import { Icon, Sprite } from '../../shared';
import { Creature } from './creature';
import { PauseOffscreen } from './pause-offscreen';

const VISIBLE_GIFTS = 3;
const MAX_LINES = 8;

interface Gift {
  readonly name: string;
  readonly sprite: string | null;
}

/** Caixa de diálogo de RPG com um recado. Tudo o que vem do convidado entra como texto. */
@Component({
  selector: 'app-mural-card',
  imports: [Creature, FullDatePipe, Icon, PauseOffscreen, RelativeDatePipe, Sprite],
  host: { '[attr.data-tier]': 'entry().tier' },
  templateUrl: './mural-card.html',
  styleUrl: './mural-card.css',
})
export class MuralCard {
  readonly entry = input.required<MuralEntry>();

  private readonly catalog = inject(CatalogStore);
  private readonly gifts = computed<readonly Gift[]>(() => {
    const sprites = new Map(this.catalog.items().map(({ name, sprite }) => [name, sprite]));
    return this.entry().item_names.map((name) => ({ name, sprite: sprites.get(name) ?? null }));
  });
  protected readonly shownGifts = computed(() => this.gifts().slice(0, VISIBLE_GIFTS));
  protected readonly otherGifts = computed(() => this.gifts().slice(VISIBLE_GIFTS));

  /** Quebra de linha é bem-vinda; uma palavra por linha para tomar o mural inteiro, não. */
  protected readonly message = computed(() => {
    const lines = this.entry().message.split('\n');
    return lines.length > MAX_LINES ? lines.filter(Boolean).join(' ') : this.entry().message;
  });
}
