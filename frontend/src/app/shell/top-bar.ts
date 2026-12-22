import { Component, computed, effect, type ElementRef, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AudioService } from '../core/audio/audio-service';
import { MochilaStore } from '../core/state/mochila.store';
import { Icon, IconButton, Motion, springFast } from '../shared';

@Component({
  selector: 'app-top-bar',
  imports: [Icon, IconButton, RouterLink],
  templateUrl: './top-bar.html',
  styleUrl: './top-bar.css',
})
export class TopBar {
  protected readonly audio = inject(AudioService);
  protected readonly mochila = inject(MochilaStore);
  protected readonly bagLabel = computed(() => {
    const count = this.mochila.count();
    if (count === 0) {
      return 'Mochila, vazia';
    }
    return count === 1 ? 'Mochila, 1 presente' : `Mochila, ${count} presentes`;
  });

  private readonly badge = viewChild<ElementRef<HTMLElement>>('badge');

  constructor() {
    const motion = inject(Motion);
    let previous = 0;
    effect(() => {
      const count = this.mochila.count();
      const badge = this.badge()?.nativeElement;
      if (badge && count > previous) {
        motion.play(badge, { scale: [1.7, 1], ease: springFast() });
      }
      previous = count;
    });
  }
}
