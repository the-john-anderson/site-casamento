import { Component, inject, input } from '@angular/core';

import { LEGAL_CONTROLLER } from '../../core/legal/legal';
import { ContactLink } from './contact-link';

/** Quem responde pelo site e como falar com essa pessoa. Os dados entram na hora do build. */
@Component({
  selector: 'app-controller-card',
  imports: [ContactLink],
  host: { 'data-testid': 'controller-info' },
  template: `
    <dl>
      <div>
        <dt>{{ nameLabel() }}</dt>
        <dd [class.missing]="controller.missingFields.includes('LEGAL_CONTROLLER_NAME')">
          {{ controller.name }}
        </dd>
      </div>
      @if (controller.document; as document) {
        <div>
          <dt>CNPJ</dt>
          <dd>{{ document }}</dd>
        </div>
      }
      <div>
        <dt>Canal de atendimento</dt>
        <dd><app-contact-link /></dd>
      </div>
    </dl>
  `,
  styles: `
    :host {
      display: block;
      padding: 1.25rem;
      border: 2px solid var(--pm-ink);
      border-radius: var(--shape-lg);
      background: var(--md-surface-container);
      box-shadow: var(--elevation-1);
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr));
      gap: 1rem 1.5rem;
    }
    dt {
      color: var(--md-on-surface-variant);
      font-size: var(--text-caption);
    }
    dd {
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .missing {
      color: var(--md-error);
    }
  `,
})
export class ControllerCard {
  readonly nameLabel = input.required<string>();
  protected readonly controller = inject(LEGAL_CONTROLLER);
}
