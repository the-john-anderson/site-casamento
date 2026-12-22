import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  viewChild,
  viewChildren,
} from '@angular/core';

import { Button, CoupleNames, Icon, Motion, PixelFrame } from '../../shared';
import { actFill, captionAt, loadOrder } from './frame-math';
import { FrameStore } from './frame-store';
import { ACT_RANGES, FRAME_COUNT, FRAME_SIZE, frameInAct, frameUrl } from './manifest';
import { networkHints, planFor } from './network';
import { ScrollEngine } from './scroll-engine';

/** O coração do placar enche em degraus, como barra de vida. */
const HEART_STEPS = 6;
const SHOP_ID = 'lojinha';

@Component({
  selector: 'app-scroll-world',
  imports: [Button, CoupleNames, Icon, PixelFrame],
  templateUrl: './scroll-world.html',
  styleUrl: './scroll-world.css',
})
export class ScrollWorld {
  protected readonly size = FRAME_SIZE;
  protected readonly stillMedia = '(prefers-reduced-motion: reduce), (scripting: none)';
  protected readonly altar = frameUrl(frameInAct(2, 1));
  protected readonly acts = [
    {
      tag: 'Ato 1',
      title: 'Era uma vez dois jogadores no mesmo mapa',
      text: 'John veio de um lado, Laila veio do outro. Ninguém leu o tutorial.',
      alt: 'Dois bonequinhos em pixel art caminham um até o outro numa campina',
      cover: frameUrl(0),
      still: frameUrl(frameInAct(0, 0.9)),
    },
    {
      tag: 'Ato 2',
      title: 'Um joelho no chão, dois corações no máximo',
      text: 'A pergunta apareceu na tela. A resposta foi SIM antes de o texto terminar.',
      alt: 'Um bonequinho se ajoelha diante do outro, e um coração aparece no céu do entardecer',
      cover: frameUrl(frameInAct(1, 0.8)),
      still: frameUrl(frameInAct(1, 0.8)),
    },
  ];

  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly skip = viewChild.required<unknown, ElementRef<HTMLElement>>('skip', {
    read: ElementRef,
  });
  private readonly hearts = viewChildren<ElementRef<HTMLElement>>('heart');

  private readonly motion = inject(Motion);
  private engine: ScrollEngine | null = null;
  private caption = 0;
  private readonly fills = ACT_RANGES.map(() => 0);

  constructor() {
    const injector = inject(Injector);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      destroyRef.onDestroy(this.hideSkipAfterHero());
      // Acompanha quem liga ou desliga o movimento reduzido com a página aberta.
      effect(
        () => {
          this.motion.reduced();
          this.engine?.destroy();
          this.engine = this.motion.enabled() ? this.startEngine() : null;
        },
        { injector },
      );
    });
    destroyRef.onDestroy(() => this.engine?.destroy());
  }

  protected goToShop(event: MouseEvent): void {
    const shop = document.getElementById(SHOP_ID);
    // Ctrl+clique e afins seguem como link comum.
    if (!shop || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    event.preventDefault();
    shop.scrollIntoView({ behavior: 'instant', block: 'start' });
    const target = shop.querySelector<HTMLElement>('h2') ?? shop;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }

  /** O link do altar existe desde o começo: focá-lo pelo teclado leva a história até ele. */
  protected revealFinale(): void {
    if (this.engine && this.caption !== ACT_RANGES.length - 1) {
      const { bottom } = this.track().nativeElement.getBoundingClientRect();
      window.scrollBy({ top: bottom - window.innerHeight, behavior: 'instant' });
    }
  }

  private startEngine(): ScrollEngine | null {
    // Sem as APIs de observação (jsdom, navegador muito antigo) fica a imagem parada do frame 0.
    if (typeof ResizeObserver === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return null;
    }
    const plan = planFor(networkHints());
    const frames = new FrameStore({
      url: frameUrl,
      order: loadOrder(FRAME_COUNT, plan.stride),
      concurrency: plan.concurrency,
      onReady: () => {
        this.engine?.wake();
      },
    });
    return new ScrollEngine({
      track: this.track().nativeElement,
      stage: this.stage().nativeElement,
      canvas: this.canvas().nativeElement,
      frameCount: FRAME_COUNT,
      frames,
      onFrame: (frame) => {
        this.paint(frame);
      },
    });
  }

  /** Roda dentro do requestAnimationFrame: escreve direto no DOM e só quando algo muda. */
  private paint(frame: number): void {
    const caption = captionAt(frame, ACT_RANGES);
    if (caption !== this.caption) {
      this.caption = caption;
      this.stage().nativeElement.dataset['act'] = String(caption);
    }
    ACT_RANGES.forEach((act, index) => {
      const fill = Math.round(actFill(frame, act) * HEART_STEPS) / HEART_STEPS;
      if (fill !== this.fills[index]) {
        this.fills[index] = fill;
        this.hearts()[index]?.nativeElement.style.setProperty('--fill', String(fill));
      }
    });
  }

  private hideSkipAfterHero(): () => void {
    if (typeof IntersectionObserver === 'undefined') {
      return () => undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const isInHero = entries.at(-1)?.isIntersecting ?? true;
        this.skip().nativeElement.classList.toggle('is-away', !isInHero);
      },
      // O herói acabou quando a lojinha já ocupa mais da metade da tela.
      { rootMargin: '-45% 0px 0px 0px' },
    );
    observer.observe(this.track().nativeElement);
    return () => {
      observer.disconnect();
    };
  }
}
