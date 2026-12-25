import { TestBed } from '@angular/core/testing';

import {
  LEGAL_CONTROLLER,
  PRIVACY_VERSION,
  PRIVACY_VERSION_DATE,
  resolveLegalController,
  RETENTION_DAYS_AFTER_WEDDING,
  RETENTION_DEADLINE,
  WEDDING_DATE,
} from './legal';

const longDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' });

describe('Dados legais', () => {
  it('escreve por extenso a mesma data da versão', () => {
    expect(PRIVACY_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(longDate.format(new Date(PRIVACY_VERSION))).toBe(PRIVACY_VERSION_DATE);
  });

  it('conta o prazo de guarda a partir da festa', () => {
    const wedding = new Date('2027-05-29');
    expect(longDate.format(wedding)).toBe(WEDDING_DATE);
    wedding.setUTCDate(wedding.getUTCDate() + RETENTION_DAYS_AFTER_WEDDING);
    expect(longDate.format(wedding)).toBe(RETENTION_DEADLINE);
  });

  it('monta o link do canal de atendimento', () => {
    expect(
      resolveLegalController({
        name: ' Fulana de Tal ',
        document: '12.345.678/0001-90',
        contactEmail: ' privacidade@example.com ',
      }),
    ).toEqual({
      name: 'Fulana de Tal',
      document: '12.345.678/0001-90',
      contactEmail: 'privacidade@example.com',
      contactHref: 'mailto:privacidade@example.com',
      missingFields: [],
    });
  });

  it('marca só o que falta preencher; o CNPJ é opcional', () => {
    const controller = resolveLegalController({
      name: 'Fulana de Tal',
      document: ' ',
      contactEmail: '',
    });
    expect(controller.name).toBe('Fulana de Tal');
    expect(controller.document).toBeNull();
    expect(controller.contactEmail).toBe('[PREENCHER LEGAL_CONTACT_EMAIL]');
    expect(controller.contactHref).toBeNull();
    expect(controller.missingFields).toEqual(['LEGAL_CONTACT_EMAIL']);
  });

  it('sai com os marcadores quando o build não recebe os dados', () => {
    expect(TestBed.inject(LEGAL_CONTROLLER).missingFields).toEqual([
      'LEGAL_CONTROLLER_NAME',
      'LEGAL_CONTACT_EMAIL',
    ]);
  });
});
