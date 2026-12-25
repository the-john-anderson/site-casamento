import { InjectionToken } from '@angular/core';

/**
 * Versão vigente dos Termos de Uso e da Política de Privacidade: a data em que o texto mudou.
 * O pedido guarda a que o convidado aceitou. Mude junto com `PRIVACY_VERSION` do backend
 * (app/domain/models.py): o servidor recusa qualquer outra com `privacy-outdated`.
 */
export const PRIVACY_VERSION = '2026-12-24';
export const PRIVACY_VERSION_DATE = '24 de dezembro de 2026';
export const WEDDING_DATE = '29 de maio de 2027';
/** Prazo de guarda no site. Mude junto com `RETENTION_DEADLINE` de scripts/lgpd_purge.py. */
export const RETENTION_DEADLINE = '25 de novembro de 2027';
export const RETENTION_DAYS_AFTER_WEDDING = 180;
/** O mesmo `BACKUP_RETENTION_DAYS` do docker-compose.yml. */
export const BACKUP_RETENTION_DAYS = 30;

/**
 * Constantes que o `define` do Angular grava no JavaScript (scripts/ng-build.mjs). Vazias em
 * desenvolvimento. O `typeof` cobre os testes que rodam sem o build.
 */
declare const LEGAL_CONTROLLER_NAME: string | undefined;
declare const LEGAL_CONTROLLER_DOCUMENT: string | undefined;
declare const LEGAL_CONTACT_EMAIL: string | undefined;

export type RequiredLegalField = 'LEGAL_CONTROLLER_NAME' | 'LEGAL_CONTACT_EMAIL';

export interface LegalController {
  /** Nome de quem responde pelos dados, ou o marcador de preenchimento. */
  readonly name: string;
  /** CNPJ, opcional. Nunca CPF: a página é pública. */
  readonly document: string | null;
  /** E-mail do canal de atendimento, ou o marcador de preenchimento. */
  readonly contactEmail: string;
  /** `null` enquanto faltar o e-mail. */
  readonly contactHref: string | null;
  readonly missingFields: readonly RequiredLegalField[];
}

export function resolveLegalController(raw: {
  readonly name: string;
  readonly document: string;
  readonly contactEmail: string;
}): LegalController {
  const missingFields: RequiredLegalField[] = [];
  const orMarker = (value: string, field: RequiredLegalField): string => {
    if (value) {
      return value;
    }
    missingFields.push(field);
    return `[PREENCHER ${field}]`;
  };
  const email = raw.contactEmail.trim();
  return {
    name: orMarker(raw.name.trim(), 'LEGAL_CONTROLLER_NAME'),
    document: raw.document.trim() || null,
    contactEmail: orMarker(email, 'LEGAL_CONTACT_EMAIL'),
    contactHref: email ? `mailto:${email}` : null,
    missingFields,
  };
}

export const LEGAL_CONTROLLER = new InjectionToken<LegalController>('LEGAL_CONTROLLER', {
  providedIn: 'root',
  factory: () =>
    resolveLegalController({
      name: typeof LEGAL_CONTROLLER_NAME === 'string' ? LEGAL_CONTROLLER_NAME : '',
      document: typeof LEGAL_CONTROLLER_DOCUMENT === 'string' ? LEGAL_CONTROLLER_DOCUMENT : '',
      contactEmail: typeof LEGAL_CONTACT_EMAIL === 'string' ? LEGAL_CONTACT_EMAIL : '',
    }),
});
