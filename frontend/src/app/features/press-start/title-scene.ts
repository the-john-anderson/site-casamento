import { Component } from '@angular/core';

import { LANTERNS, SCENE_PATHS } from './title-scene-paths';

/** Barraquinha iluminada no fim de tarde: cenário da tela de título. Puro enfeite. */
@Component({
  selector: 'app-title-scene',
  host: { 'aria-hidden': 'true' },
  template: `
    <svg
      viewBox="0 0 440 96"
      preserveAspectRatio="xMidYMax slice"
      shape-rendering="crispEdges"
      focusable="false"
    >
      @for (path of paths; track path.tone) {
        <path [attr.d]="path.d" [attr.data-tone]="path.tone" />
      }
      @for (lantern of lanterns; track lantern.x; let i = $index) {
        <g class="lantern" [style.--i]="i % 4">
          <rect
            class="glow"
            [attr.x]="lantern.x - 4"
            [attr.y]="lantern.y - 2"
            width="9"
            height="9"
          />
          <rect
            class="glow"
            [attr.x]="lantern.x - 2"
            [attr.y]="lantern.y - 4"
            width="5"
            height="13"
          />
          <rect class="shell" [attr.x]="lantern.x - 2" [attr.y]="lantern.y" width="5" height="5" />
          <rect
            class="flame"
            [attr.x]="lantern.x - 1"
            [attr.y]="lantern.y + 1"
            width="3"
            height="3"
          />
        </g>
      }
    </svg>
  `,
  styleUrl: './title-scene.css',
})
export class TitleScene {
  protected readonly paths = SCENE_PATHS;
  protected readonly lanterns = LANTERNS;
}
