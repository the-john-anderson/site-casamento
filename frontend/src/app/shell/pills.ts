import { NgTemplateOutlet } from '@angular/common';
import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AudioService } from '../core/audio/audio-service';
import { SectionScroller } from '../core/stage/section-scroller';
import { type Section, SECTIONS, Stage } from '../core/stage/stage';
import { MochilaStore } from '../core/state/mochila.store';
import { Icon, Motion, springFast } from '../shared';

/** `home` é a página das seções, `bag` é a Mochila e `page`, qualquer outra. */
export type Place = 'home' | 'bag' | 'page';

const LABELS: Readonly<Record<Section, string>> = {
  historia: 'História',
  mural: 'Mural',
  lojinha: 'Lojinha',
};

/**
 * Pílulas de navegação, Mochila e som. Só flutuam na página inicial: nas outras rolam com o conteúdo,
 * para nada cobrir o botão de pagar, o resumo do pedido ou um campo com o teclado virtual aberto. O
 * som é exceção em tela larga: fica preso na margem livre, ao lado da coluna de conteúdo.
 */
@Component({
  selector: 'app-pills',
  imports: [Icon, NgTemplateOutlet, RouterLink],
  host: { 'data-testid': 'pills', '[attr.data-place]': 'place()' },
  templateUrl: './pills.html',
  styleUrl: './pills.css',
})
export class Pills {
  readonly place = input.required<Place>();

  protected readonly audio = inject(AudioService);
  protected readonly mochila = inject(MochilaStore);
  private readonly stage = inject(Stage);
  private readonly scroller = inject(SectionScroller);
  private readonly motion = inject(Motion);

  protected readonly sections = SECTIONS.map((id) => ({ id, label: LABELS[id] }));
  protected readonly active = this.stage.section;
  protected readonly activeIndex = computed(() =>
    SECTIONS.findIndex((section) => section === this.active()),
  );
  /** Fora da inicial, voltar ao site é voltar para onde o convidado estava. */
  protected readonly lastSection = signal<Section | undefined>(undefined);
  protected readonly musicOn = computed(() => !this.audio.muted() && !this.audio.musicMuted());
  protected readonly bagLabel = computed(() => {
    const count = this.mochila.count();
    if (count === 0) {
      return 'Mochila, vazia';
    }
    return count === 1 ? 'Mochila, 1 presente' : `Mochila, ${count} presentes`;
  });

  private readonly badge = viewChild<ElementRef<HTMLElement>>('badge');

  constructor() {
    effect(() => {
      const section = this.active();
      if (section !== null) {
        this.lastSection.set(section);
      }
    });
    // Enquanto o que já estava salvo não chega, não há "item novo" para comemorar.
    let known: number | null = null;
    afterRenderEffect(() => {
      const count = this.mochila.count();
      const badge = this.badge()?.nativeElement;
      if (badge && known !== null && count > known) {
        this.motion.play(badge, { scale: [1.7, 1], ease: springFast() });
      }
      known = this.mochila.restored() ? count : null;
    });
  }

  protected goTo(event: MouseEvent, section: Section): void {
    this.audio.play('click');
    this.scroller.follow(event, section, this.motion.reduced() ? 'instant' : 'smooth');
  }

  protected toggleMute(): void {
    this.audio.toggleMute();
    this.audio.play('click');
  }

  protected toggleMusic(): void {
    this.audio.toggleMusic();
    this.audio.play('click');
  }
}
