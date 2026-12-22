import { Component, computed, input, linkedSignal } from '@angular/core';

import { Icon } from './icon';

/** Sprite de `public/assets/sprites/`. Se o arquivo faltar, mostra um pacote de presente. */
@Component({
  selector: 'pm-sprite',
  imports: [Icon],
  host: { '[style.--sprite-size.px]': 'size()' },
  template: `
    @if (failed()) {
      <span class="fallback" [attr.role]="alt() ? 'img' : null" [attr.aria-label]="alt() || null">
        <pm-icon name="gift" />
      </span>
    } @else {
      <img
        class="pixelated"
        [src]="url()"
        [alt]="alt()"
        [width]="size()"
        [height]="size()"
        loading="lazy"
        decoding="async"
        draggable="false"
        (error)="failed.set(true)"
      />
    }
  `,
  styles: `
    @layer components {
      :host {
        display: block;
        width: min(var(--sprite-size), 100%);
        aspect-ratio: 1;
      }
      img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: contain;
      }
      .fallback {
        --icon-size: 62.5%;
        display: grid;
        width: 100%;
        height: 100%;
        place-items: center;
        color: var(--md-tertiary);
      }
    }
  `,
})
export class Sprite {
  /** Nome do arquivo, como em `CatalogItem.sprite`. */
  readonly file = input.required<string>();
  /** Vazio quando o nome do item já está escrito ao lado. */
  readonly alt = input('');
  /** Lado em px. Múltiplos de 64 mantêm o pixel nítido. */
  readonly size = input(128);
  protected readonly url = computed(() => `/assets/sprites/${encodeURIComponent(this.file())}`);
  protected readonly failed = linkedSignal({ source: this.file, computation: () => false });
}
