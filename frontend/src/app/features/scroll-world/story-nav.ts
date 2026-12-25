import { Component, input, output } from '@angular/core';

import { Icon } from '../../shared';

/** Barra fixa de comandos RPG sob o balão da história (Voltar, progresso e Avançar). */
@Component({
  selector: 'app-story-nav',
  imports: [Icon],
  host: { '[hidden]': 'hidden()' },
  template: `
    <div
      class="bar"
      data-testid="story-nav"
      role="group"
      aria-label="Controles da história"
      [hidden]="hidden()"
    >
      <button
        type="button"
        class="btn prev"
        data-testid="story-prev"
        [disabled]="activeLine() === 0"
        (click)="step.emit(-1)"
      >
        <pm-icon name="arrow-left" />
        <span>Voltar</span>
      </button>

      <div class="status" aria-hidden="true">
        <div class="pips">
          @for (pip of indices(); track pip) {
            <span
              class="pip"
              [class.is-done]="pip < activeLine()"
              [class.is-now]="pip === activeLine()"
            ></span>
          }
        </div>
        <p class="guide">
          <span class="guide-desktop">Use <kbd>←</kbd> <kbd>→</kbd> ou clique</span>
          <span class="guide-touch">Toque ou deslize</span>
        </p>
      </div>

      <button
        type="button"
        class="btn next"
        data-testid="story-next"
        [class.is-nudge]="activeLine() === 0"
        (click)="step.emit(1)"
      >
        <span>{{ activeLine() === totalBeats() - 1 ? 'Ver final' : 'Avançar' }}</span>
        <pm-icon name="arrow-right" />
      </button>
    </div>
  `,
  styleUrl: './story-nav.css',
})
export class StoryNav {
  readonly activeLine = input.required<number>();
  readonly totalBeats = input.required<number>();
  readonly indices = input.required<readonly number[]>();
  readonly hidden = input(false);
  readonly step = output<-1 | 1>();
}
