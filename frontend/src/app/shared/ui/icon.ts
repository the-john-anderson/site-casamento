import { Component, computed, input } from '@angular/core';

import { type IconName, iconPath } from './icon-paths';

/** Ícone pixelado decorativo (12x12). O nome acessível vem de quem o contém. */
@Component({
  selector: 'pm-icon',
  template: `
    <svg viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true" focusable="false">
      <path [attr.d]="path()" fill="currentColor" />
    </svg>
  `,
  styles: `
    @layer components {
      :host {
        display: inline-block;
        flex: none;
        width: var(--icon-size, 1.5rem);
        height: var(--icon-size, 1.5rem);
      }
      svg {
        display: block;
        width: 100%;
        height: 100%;
      }
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  protected readonly path = computed(() => iconPath(this.name()));
}
