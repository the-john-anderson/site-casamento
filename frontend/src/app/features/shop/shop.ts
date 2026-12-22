import { Component, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { type CatalogItem } from '../../core/api/models';
import { CatalogStore } from '../../core/state/catalog.store';
import { Button, Snackbar, SpringIn, StaggerList } from '../../shared';
import { ItemCard } from './item-card';
import { ItemDialog, type ItemPlaced } from './item-dialog';

@Component({
  selector: 'app-shop',
  imports: [Button, ItemCard, ItemDialog, RouterLink, SpringIn, StaggerList],
  templateUrl: './shop.html',
  styleUrl: './shop.css',
})
export class Shop {
  protected readonly store = inject(CatalogStore);
  protected readonly selected = signal<CatalogItem | null>(null);
  protected readonly choosing = signal(false);
  private readonly snackbar = inject(Snackbar);
  private readonly router = inject(Router);

  constructor() {
    // "Ver Mochila" não faz sentido depois que o convidado já saiu da lojinha.
    inject(DestroyRef).onDestroy(() => {
      this.snackbar.dismiss();
    });
  }

  protected choose(item: CatalogItem): void {
    this.selected.set(item);
    this.choosing.set(true);
  }

  protected onPlaced({ updated }: ItemPlaced): void {
    this.snackbar.show(updated ? 'Valor atualizado!' : 'Foi para a Mochila!', {
      tone: 'success',
      action: { label: 'Ver Mochila', run: () => void this.router.navigateByUrl('/mochila') },
    });
  }
}
