import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RETENTION_DEADLINE, WEDDING_DATE } from '../../core/legal/legal';
import { ContactLink } from './contact-link';
import { ControllerCard } from './controller-card';
import { LegalPage, type TocItem } from './legal-page';

const TOC: readonly TocItem[] = [
  { id: 'natureza', label: 'Presentes simbólicos, sem entrega' },
  { id: 'pagamento', label: 'Quem recebe e como pagar' },
  { id: 'recados', label: 'Recados no mural' },
  { id: 'estorno', label: 'Estorno' },
  { id: 'privacidade', label: 'Privacidade e duração do site' },
  { id: 'contato', label: 'Contato e lei aplicável' },
];

@Component({
  selector: 'app-terms',
  imports: [ContactLink, ControllerCard, LegalPage, RouterLink],
  host: { class: 'page', 'data-testid': 'terms-page' },
  templateUrl: './terms.html',
  styleUrl: './legal-content.css',
})
export class Terms {
  protected readonly toc = TOC;
  protected readonly weddingDate = WEDDING_DATE;
  protected readonly retentionDeadline = RETENTION_DEADLINE;
}
