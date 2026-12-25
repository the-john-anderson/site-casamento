import { Component, inject } from '@angular/core';

import { LEGAL_CONTROLLER } from '../../core/legal/legal';

/** E-mail do canal de atendimento, ou o marcador enquanto ele não foi preenchido. */
@Component({
  selector: 'app-contact-link',
  template: `
    @if (controller.contactHref; as href) {
      <a [href]="href">{{ controller.contactEmail }}</a>
    } @else {
      <span class="missing">{{ controller.contactEmail }}</span>
    }
  `,
  styles: `
    :host {
      overflow-wrap: anywhere;
    }
    a {
      color: var(--md-primary);
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 0.2em;
    }
    .missing {
      color: var(--md-error);
      font-weight: 700;
    }
  `,
})
export class ContactLink {
  protected readonly controller = inject(LEGAL_CONTROLLER);
}
