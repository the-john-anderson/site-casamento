import {
  afterNextRender,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { stagger } from 'animejs';

import { type OrderView } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { BrlPipe } from '../../core/money/brl.pipe';
import { CatalogStore } from '../../core/state/catalog.store';
import { Button, Motion, PixelBurst, PixelFrame, springSlow, Sprite } from '../../shared';
import { Couple } from '../../shared/ui/couple';

/** Pagamento confirmado: a festa volta, mas a confirmação e o valor ficam em texto claro. */
@Component({
  selector: 'app-level-up',
  imports: [BrlPipe, Button, Couple, PixelBurst, PixelFrame, RouterLink, Sprite],
  template: `
    <div class="stage">
      <pm-pixel-burst />
      <h1 id="order-title" #title tabindex="-1">
        <span class="sr-only">Pagamento confirmado! Level Up!</span>
        <span aria-hidden="true" class="letters">
          @for (letter of letters; track $index) {
            <span [class.gap]="letter === ' '">{{ letter }}</span>
          }
        </span>
      </h1>
      <pm-couple pose="cheer" class="couple" />
      <ul #gifts class="gifts" aria-hidden="true">
        @for (sprite of sprites(); track sprite) {
          <li><pm-sprite [name]="sprite" [size]="72" /></li>
        }
      </ul>
    </div>

    <pm-pixel-frame tone="paper">
      <p class="lead">Pagamento confirmado</p>
      <p class="paid">
        Valor: <strong>{{ order().total | brl }}</strong>, {{ how() }}. O recibo é enviado para o
        seu <span class="whitespace-nowrap">e-mail</span>.
      </p>
      <p class="subtitle">John &amp; Laila ganharam:</p>
      <ul class="loot">
        @for (line of order().lines; track line.item_id) {
          <li>{{ line.name }}</li>
        }
      </ul>
      @if (tierNote(); as note) {
        <p class="tier-note">{{ note }}</p>
      }
    </pm-pixel-frame>

    <div class="next">
      @if (tierNote()) {
        <a pmButton size="lg" routerLink="/" fragment="mural">Ver o mural</a>
        <a pmButton size="lg" variant="outlined" routerLink="/" fragment="lojinha">
          Voltar à lojinha
        </a>
      } @else {
        <a pmButton size="lg" routerLink="/" fragment="lojinha">Voltar à lojinha</a>
      }
    </div>
  `,
  styleUrl: './level-up.css',
})
export class LevelUp {
  readonly order = input.required<OrderView>();
  /** `true` na primeira vez que o convidado vê o pedido pago: toca a fanfarra e leva o foco. */
  readonly fresh = input.required<boolean>();

  protected readonly letters = Array.from('Level Up!');
  private readonly catalog = inject(CatalogStore);
  protected readonly sprites = computed(() =>
    this.order()
      .lines.map((line) => this.catalog.itemsById().get(line.item_id)?.sprite)
      .filter((sprite) => sprite !== undefined)
      .slice(0, 5),
  );
  protected readonly how = computed(() => {
    const { method, installments } = this.order();
    if (method === 'pix') {
      return 'pago com Pix';
    }
    return `pago no cartão de crédito${installments > 1 ? ` em ${installments}x sem juros` : ''}`;
  });
  /** Sem recado, a tela não fala do mural. */
  protected readonly tierNote = computed(() => {
    switch (this.order().immortal_tier) {
      case 'none':
        return null;
      case 'common':
        return 'Seu recado já está no mural dos noivos.';
      case 'gold':
        return 'Seu recado já está no Hall da Fama do mural, com destaque dourado.';
      case 'legendary':
        return 'Seu recado já está no Hall da Fama do mural, no Modo Lendário.';
    }
  });
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly gifts = viewChild.required<ElementRef<HTMLElement>>('gifts');
  private readonly burst = viewChild.required(PixelBurst);

  constructor() {
    const audio = inject(AudioService);
    const motion = inject(Motion);
    // Quem chegou por um link do site perdeu o foco junto com ele.
    const arrivedByLink = inject(Router).navigated;
    afterNextRender(() => {
      const title = this.title().nativeElement;
      if (this.fresh() || arrivedByLink) {
        title.focus({ preventScroll: true });
      }
      if (!this.fresh()) {
        return;
      }
      title.ownerDocument.defaultView?.scrollTo({ top: 0 });
      audio.play('level-up');
      this.burst().fire(44, 260);
      motion.play(title.querySelectorAll('.letters span'), {
        y: [-90, 0],
        scale: [1.5, 1],
        delay: stagger(70),
        ease: springSlow(),
      });
      motion.play(Array.from(this.gifts().nativeElement.children), {
        y: [
          { to: -28, ease: 'outQuad' },
          { to: 0, ease: 'inQuad' },
        ],
        duration: 480,
        delay: stagger(110, { start: 500 }),
        loop: 2,
      });
    });
  }
}
