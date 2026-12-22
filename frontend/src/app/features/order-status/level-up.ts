import {
  afterNextRender,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { stagger } from 'animejs';

import { type OrderView } from '../../core/api/models';
import { AudioService } from '../../core/audio/audio-service';
import { BrlPipe } from '../../core/money/brl.pipe';
import { CatalogStore } from '../../core/state/catalog.store';
import { Button, Motion, PixelBurst, PixelFrame, Progress, springSlow, Sprite } from '../../shared';

/** Pagamento confirmado: fanfarra, letras saltando e XP cheio. Calmo com movimento reduzido. */
@Component({
  selector: 'app-level-up',
  imports: [BrlPipe, Button, PixelBurst, PixelFrame, Progress, RouterLink, Sprite],
  template: `
    <div class="stage">
      <pm-pixel-burst />
      <h1 id="order-title" #title tabindex="-1">
        <span class="sr-only">Level Up! Pagamento confirmado.</span>
        <span aria-hidden="true" class="letters">
          @for (letter of letters; track $index) {
            <span [class.gap]="letter === ' '">{{ letter }}</span>
          }
        </span>
      </h1>
      <ul #gifts class="gifts" aria-hidden="true">
        @for (sprite of sprites(); track sprite) {
          <li><pm-sprite [file]="sprite" [size]="96" /></li>
        }
      </ul>
    </div>

    <pm-pixel-frame tone="paper">
      <p class="lead">Pagamento confirmado! John &amp; Laila ganharam:</p>
      <ul class="loot">
        @for (line of order().lines; track line.item_id) {
          <li>
            {{ line.name }}
            @if (line.overkill) {
              <strong>(Modo Patrão)</strong>
            }
          </li>
        }
      </ul>
      <p>
        Total de <strong>{{ order().total | brl }}</strong>. A Nota Fiscal da Poké Mart vai para o
        seu e-mail.
      </p>
      @if (order().immortal_tier === 'none') {
        <p>Se você deixou um recado, ele já está no mural.</p>
      } @else {
        <p>Seu recado imortal já brilha no Hall da Fama.</p>
      }
    </pm-pixel-frame>

    <div class="xp">
      <p aria-hidden="true">
        <span>Amizade com os noivos</span><span>Nv. {{ xp() === 100 ? 100 : 99 }}</span>
      </p>
      <pm-progress label="Experiência de amizade" [value]="xp()" />
    </div>

    <div class="next">
      <a pmButton size="lg" routerLink="/" fragment="mural">Ver o mural</a>
      <a pmButton size="lg" variant="outlined" routerLink="/" fragment="lojinha">
        Voltar à lojinha
      </a>
    </div>
  `,
  styleUrl: './level-up.css',
})
export class LevelUp {
  readonly order = input.required<OrderView>();
  /** `true` na primeira vez que o convidado vê o pedido pago: toca a fanfarra e leva o foco. */
  readonly fresh = input.required<boolean>();

  protected readonly letters = Array.from('Level Up!');
  protected readonly xp = signal(12);
  private readonly catalog = inject(CatalogStore);
  protected readonly sprites = computed(() =>
    this.order()
      .lines.map((line) => this.catalog.itemsById().get(line.item_id)?.sprite)
      .filter((sprite) => sprite !== undefined)
      .slice(0, 5),
  );
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly gifts = viewChild.required<ElementRef<HTMLElement>>('gifts');
  private readonly burst = viewChild.required(PixelBurst);

  constructor() {
    const audio = inject(AudioService);
    const motion = inject(Motion);
    // Quem chegou por um link do site perdeu o foco junto com ele.
    const arrivedByLink = inject(Router).navigated;
    afterNextRender(() => {
      this.xp.set(100);
      const title = this.title().nativeElement;
      if (this.fresh() || arrivedByLink) {
        title.focus({ preventScroll: true });
      }
      if (!this.fresh()) {
        return;
      }
      title.ownerDocument.defaultView?.scrollTo({ top: 0 });
      audio.playLevelUp();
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
