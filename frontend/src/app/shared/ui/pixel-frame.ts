import { Component, input } from '@angular/core';

export type FrameTone = 'night' | 'paper' | 'gold' | 'berry' | 'meadow';

/** Moldura 16-bit de borda dupla e cantos em degrau: `<pm-pixel-frame tone="paper">texto</pm-pixel-frame>`. */
@Component({
  selector: 'pm-pixel-frame',
  host: { '[attr.data-tone]': 'tone()' },
  template: `
    <div class="ink pixel-corners">
      <div class="edge pixel-corners">
        <div class="body pixel-corners"><ng-content /></div>
      </div>
    </div>
  `,
  styles: `
    @layer components {
      :host {
        --frame-edge: var(--md-outline);
        --frame-bg: var(--md-surface-container);
        display: block;
        color: var(--md-on-surface);
      }
      :host([data-tone='paper']) {
        --frame-edge: #b98a4a;
        --frame-bg: var(--md-inverse-surface);
        color: var(--md-inverse-on-surface);
      }
      :host([data-tone='gold']) {
        --frame-edge: var(--md-primary);
        --frame-bg: var(--md-primary-container);
        color: var(--md-on-primary-container);
      }
      :host([data-tone='berry']) {
        --frame-edge: var(--md-tertiary);
        --frame-bg: var(--md-tertiary-container);
        color: var(--md-on-tertiary-container);
      }
      :host([data-tone='meadow']) {
        --frame-edge: var(--md-secondary);
        --frame-bg: var(--md-secondary-container);
        color: var(--md-on-secondary-container);
      }
      .ink,
      .edge {
        height: 100%;
        padding: 4px;
      }
      .ink {
        background: var(--pm-ink);
      }
      .edge {
        background: var(--frame-edge);
      }
      .body {
        height: 100%;
        padding: var(--frame-padding, 1rem 1.25rem);
        background: var(--frame-bg);
      }
    }
  `,
})
export class PixelFrame {
  readonly tone = input<FrameTone>('night');
}
