import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { LEGAL_CONTROLLER, PRIVACY_VERSION, PRIVACY_VERSION_DATE } from '../../core/legal/legal';

export interface TocItem {
  /** `id` da seção na página. */
  readonly id: string;
  readonly label: string;
}

/** Moldura das páginas legais: atalhos, versão, aviso de preenchimento e índice. */
@Component({
  selector: 'app-legal-page',
  imports: [RouterLink],
  templateUrl: './legal-page.html',
  styleUrl: './legal-page.css',
})
export class LegalPage {
  readonly heading = input.required<string>();
  readonly toc = input.required<readonly TocItem[]>();
  readonly siblingLabel = input.required<string>();
  readonly siblingPath = input.required<string>();

  protected readonly controller = inject(LEGAL_CONTROLLER);
  protected readonly version = PRIVACY_VERSION;
  protected readonly versionDate = PRIVACY_VERSION_DATE;
}
