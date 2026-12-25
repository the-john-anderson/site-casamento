import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  BACKUP_RETENTION_DAYS,
  RETENTION_DAYS_AFTER_WEDDING,
  RETENTION_DEADLINE,
  WEDDING_DATE,
} from '../../core/legal/legal';
import { ContactLink } from './contact-link';
import { ControllerCard } from './controller-card';
import { LegalPage, type TocItem } from './legal-page';
import { LegalTable } from './legal-table';
import { BROWSER_ROWS, DATA_ROWS, SERVICE_ROWS } from './privacy-tables';

const TOC: readonly TocItem[] = [
  { id: 'controlador', label: 'Quem responde pelos seus dados' },
  { id: 'dados', label: 'Quais dados usamos e para quê' },
  { id: 'compartilhamento', label: 'Com quem compartilhamos' },
  { id: 'retencao', label: 'Por quanto tempo guardamos' },
  { id: 'cookies', label: 'O que fica no seu navegador' },
  { id: 'direitos', label: 'Seus direitos' },
  { id: 'seguranca', label: 'Como protegemos' },
  { id: 'alteracoes', label: 'Mudanças nesta política' },
];

/**
 * Política de Privacidade. Cada afirmação descreve o que o código faz: mudou o tratamento, mude aqui,
 * a versão em core/legal/legal.ts e o registro em docs/LGPD_COMPLIANCE.md.
 */
@Component({
  selector: 'app-privacy',
  imports: [ContactLink, ControllerCard, LegalPage, LegalTable, RouterLink],
  host: { class: 'page', 'data-testid': 'privacy-page' },
  templateUrl: './privacy.html',
  styleUrl: './legal-content.css',
})
export class Privacy {
  protected readonly toc = TOC;
  protected readonly dataRows = DATA_ROWS;
  protected readonly serviceRows = SERVICE_ROWS;
  protected readonly browserRows = BROWSER_ROWS;
  protected readonly weddingDate = WEDDING_DATE;
  protected readonly retentionDeadline = RETENTION_DEADLINE;
  protected readonly retentionDays = RETENTION_DAYS_AFTER_WEDDING;
  protected readonly backupDays = BACKUP_RETENTION_DAYS;
}
