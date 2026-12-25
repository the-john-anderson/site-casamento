import {
  Component,
  computed,
  inject,
  InjectionToken,
  input,
  PendingTasks,
  Service,
  signal,
} from '@angular/core';

import { type PixelLayer } from '../art/pixel-art';
import { Icon } from './icon';

interface ItemArtModule {
  itemSprite(name: string): readonly PixelLayer[] | null;
}

/**
 * Os desenhos ficam em um pedaço à parte. `pm-sprite` vai no bundle inicial, junto com o `shared`
 * inteiro, e levaria os 15 produtos com ele.
 */
export const ITEM_ART_LOADER = new InjectionToken<() => Promise<ItemArtModule>>('ITEM_ART_LOADER', {
  factory: () => () => import('../art/item-sprites'),
});

/** Um carregamento para todos os `pm-sprite` da página. */
@Service()
class ItemArt {
  /** `undefined` enquanto os desenhos chegam; `null` se eles não vieram. */
  private readonly art = signal<ItemArtModule | null | undefined>(undefined);

  constructor() {
    const load = inject(ITEM_ART_LOADER);
    inject(PendingTasks).run(async () => {
      this.art.set(await load().catch(() => null));
    });
  }

  layers(name: string): readonly PixelLayer[] | null | undefined {
    const art = this.art();
    return art ? art.itemSprite(name) : art;
  }
}

/** Produto da lojinha em pixel art, em SVG. Sem desenho para o nome, mostra um pacote de presente. */
@Component({
  selector: 'pm-sprite',
  imports: [Icon],
  host: {
    '[style.--sprite-size.px]': 'size()',
    '[attr.role]': "alt() ? 'img' : null",
    '[attr.aria-label]': 'alt() || null',
    '[attr.aria-hidden]': "alt() ? null : 'true'",
  },
  template: `
    @if (layers(); as layers) {
      <svg viewBox="0 0 32 32" shape-rendering="crispEdges" focusable="false">
        @for (layer of layers; track layer.color) {
          <path [attr.d]="layer.d" [attr.fill]="layer.color" />
        }
      </svg>
    } @else if (layers() === null) {
      <pm-icon name="gift" />
    }
  `,
  styles: `
    @layer components {
      :host {
        --icon-size: 62.5%;
        display: grid;
        width: min(var(--sprite-size), 100%);
        aspect-ratio: 1;
        place-items: center;
        color: var(--md-tertiary);
      }
      /* Em coluna estreita, encolhe de 32 em 32 px: assim todo pixel do desenho tem o mesmo lado. */
      @supports (width: round(down, 1px, 1px)) {
        :host {
          width: min(var(--sprite-size), max(32px, round(down, 100%, 32px)));
        }
      }
      svg {
        display: block;
        width: 100%;
        height: 100%;
      }
    }
  `,
})
export class Sprite {
  /** Nome do desenho, como em `CatalogItem.sprite`. */
  readonly name = input.required<string>();
  /** Vazio quando o nome do item já está escrito ao lado. */
  readonly alt = input('');
  /** Lado em px. Múltiplos de 32 mantêm o pixel nítido. */
  readonly size = input(128);
  private readonly art = inject(ItemArt);
  protected readonly layers = computed(() => this.art.layers(this.name()));
}
