import { Component, computed, input } from '@angular/core';

import {
  COUPLE_FRAME,
  COUPLE_PALETTE,
  JOHN,
  type JohnPose,
  LAILA,
  type LailaPose,
} from '../art/couple-sprites';
import { toLayers } from '../art/pixel-art';

export type CouplePose = 'front' | 'hold' | 'cheer';

const POSES: Readonly<Record<CouplePose, { readonly john: JohnPose; readonly laila: LailaPose }>> =
  {
    front: { john: 'front', laila: 'front' },
    hold: { john: 'hold', laila: 'hold' },
    cheer: { john: 'cheer', laila: 'cheer' },
  };

/** John e Laila lado a lado, em SVG. É só desenho: quem usa dá o texto acessível. */
@Component({
  selector: 'pm-couple',
  host: { 'aria-hidden': 'true' },
  template: `
    <svg [attr.viewBox]="viewBox" shape-rendering="crispEdges" focusable="false">
      @for (layer of john(); track layer.color) {
        <path [attr.d]="layer.d" [attr.fill]="layer.color" />
      }
      <g [attr.transform]="lailaOffset">
        @for (layer of laila(); track layer.color) {
          <path [attr.d]="layer.d" [attr.fill]="layer.color" />
        }
      </g>
    </svg>
  `,
  styles: `
    @layer components {
      :host {
        display: block;
        aspect-ratio: 4 / 3;
      }
      svg {
        display: block;
        width: 100%;
        height: 100%;
      }
    }
  `,
})
export class Couple {
  readonly pose = input<CouplePose>('hold');
  protected readonly viewBox = `0 0 ${COUPLE_FRAME.width * 2} ${COUPLE_FRAME.height}`;
  protected readonly lailaOffset = `translate(${COUPLE_FRAME.width})`;
  protected readonly john = computed(() => toLayers(JOHN[POSES[this.pose()].john], COUPLE_PALETTE));
  protected readonly laila = computed(() =>
    toLayers(LAILA[POSES[this.pose()].laila], COUPLE_PALETTE),
  );
}
