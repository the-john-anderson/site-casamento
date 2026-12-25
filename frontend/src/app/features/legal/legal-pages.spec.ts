import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { LEGAL_CONTROLLER, PRIVACY_VERSION, resolveLegalController } from '../../core/legal/legal';
import { Privacy } from './privacy';
import { Terms } from './terms';

const FILLED = {
  name: 'Fulana de Tal & Cia.',
  document: '12.345.678/0001-90',
  contactEmail: 'privacidade@example.com',
};
const BLANK = { name: '', document: '', contactEmail: '' };

async function render(page: Type<unknown>, controller = FILLED): Promise<HTMLElement> {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: LEGAL_CONTROLLER, useValue: resolveLegalController(controller) },
    ],
  });
  const fixture = TestBed.createComponent(page);
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

/** Texto como o convidado lê, sem as quebras de linha do template. */
function textOf(element: Element | null): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function rowOf(root: HTMLElement, title: string): string {
  const row = [...root.querySelectorAll('tbody tr')].find(
    (candidate) => textOf(candidate.querySelector('.title')) === title,
  );
  return textOf(row ?? null);
}

describe.each([
  { page: Privacy, testId: 'privacy-page', heading: 'Política de Privacidade', sibling: '/termos' },
  { page: Terms, testId: 'terms-page', heading: 'Termos de Uso', sibling: '/privacidade' },
])('$heading', ({ page, testId, heading, sibling }) => {
  it('diz quem responde, a versão vigente e como falar com essa pessoa', async () => {
    const root = await render(page);
    expect(root.dataset['testid']).toBe(testId);
    expect(textOf(root.querySelector('h1'))).toBe(heading);
    expect(textOf(root.querySelector('[data-testid="legal-version"]'))).toBe(
      `Versão ${PRIVACY_VERSION}, em vigor desde 24 de dezembro de 2026`,
    );
    const card = root.querySelector('[data-testid="controller-info"]');
    expect(textOf(card)).toContain('Fulana de Tal & Cia.');
    expect(textOf(card)).toContain('12.345.678/0001-90');
    expect(textOf(card?.querySelector('a[href="mailto:privacidade@example.com"]') ?? null)).toBe(
      'privacidade@example.com',
    );
    expect(root.querySelector('[data-testid="legal-config-warning"]')).toBeNull();
    expect(root.textContent).not.toContain('PREENCHER');
  });

  it('avisa, sem deixar dúvida, que falta preencher', async () => {
    const root = await render(page, BLANK);
    const warning = root.querySelector('[data-testid="legal-config-warning"]');
    expect(textOf(warning)).toContain('Não publique assim');
    expect(textOf(warning)).toContain('LEGAL_CONTROLLER_NAME e LEGAL_CONTACT_EMAIL');
    expect(root.textContent).toContain('[PREENCHER LEGAL_CONTROLLER_NAME]');
    expect(root.textContent).toContain('[PREENCHER LEGAL_CONTACT_EMAIL]');
    expect(root.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(root.textContent).not.toContain('CNPJ');
  });

  it('aponta só o campo que falta', async () => {
    const root = await render(page, { ...FILLED, contactEmail: '' });
    const warning = textOf(root.querySelector('[data-testid="legal-config-warning"]'));
    expect(warning).toContain('LEGAL_CONTACT_EMAIL');
    expect(warning).not.toContain('LEGAL_CONTROLLER_NAME');
  });

  it('tem um índice que leva a cada seção, na ordem e com o mesmo título', async () => {
    const root = await render(page);
    const links = [...root.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Índice"] a')];
    const sections = [...root.querySelectorAll('section[id]')];
    expect(links.map((link) => link.hash.slice(1))).toEqual(sections.map(({ id }) => id));
    expect(links.map(textOf)).toEqual(
      sections.map((section) => textOf(section.querySelector('h2'))),
    );
  });

  it('leva ao outro documento; a volta ao site e a Mochila já estão nas pílulas', async () => {
    const root = await render(page);
    const links = [...root.querySelectorAll('header a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual([sibling]);
  });

  it('mantém o tom sério, sem emoji', async () => {
    const root = await render(page);
    expect(root.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('Conteúdo da Política de Privacidade', () => {
  it('liga cada dado a uma finalidade, a uma base legal e ao lugar onde fica', async () => {
    const root = await render(Privacy);
    expect(rowOf(root, 'CPF de quem paga')).toMatch(/art\. 7º, V\).*art\. 7º, II\).*não é gravado/);
    expect(rowOf(root, 'Nome completo e e-mail de quem paga')).toMatch(/art\. 7º, V\).*mural/);
    expect(rowOf(root, 'Dados do cartão')).toMatch(/código de segurança.*não são gravados/);
    expect(rowOf(root, 'Apelido e recado')).toMatch(/consentimento \(art\. 7º, I\).*retirar/);
    expect(rowOf(root, 'Endereço IP')).toMatch(/art\. 7º, IX\).*Marco Civil.*art\. 7º, II\)/);
    expect(rowOf(root, 'Aceite dos Termos e desta Política')).toContain('Versão, data e hora');
  });

  it('lista quem recebe os dados e explica a transferência internacional', async () => {
    const root = await render(Privacy);
    expect(rowOf(root, 'Asaas')).toMatch(/CPF.*endereço IP.*dez anos/);
    expect(rowOf(root, 'Resend')).toMatch(/recibo.*Estados Unidos/);
    expect(rowOf(root, 'Cloudflare')).toContain('Estados Unidos');
    expect(rowOf(root, 'Microsoft Azure')).toContain('Brasil');
    const transfer = textOf(root.querySelector('#transferencia'));
    for (const topic of [
      'Forma e finalidade',
      'Destino',
      'Duração',
      'art. 33, IX',
      'Responsabilidades e segurança',
      'Seus direitos',
    ]) {
      expect(transfer).toContain(topic);
    }
  });

  it('fixa o prazo e diz o que acontece com os recados e com as cópias', async () => {
    const root = await render(Privacy);
    const retention = textOf(root.querySelector('#retencao'));
    expect(retention).toContain('25 de novembro de 2027, 180 dias depois da festa');
    expect(retention).toContain('Os recados são apagados');
    expect(retention).toContain('duram 30 dias');
  });

  it('declara tudo o que o site grava no navegador', async () => {
    const root = await render(Privacy);
    const names = [...root.querySelectorAll('#cookies .title')].map(textOf);
    expect(names).toEqual([
      'order_token',
      'pokemart.mochila',
      'pokemart.pedido',
      'pokemart.tentativa',
      'pokemart.audio.mudo',
      'pokemart.audio.sem-musica',
      'pokemart.start',
    ]);
    expect(textOf(root.querySelector('#cookies'))).toContain(
      'não usa cookies de publicidade, de análise de audiência nem de rastreamento',
    );
  });

  it('explica os direitos do titular, como pedir e como recorrer à ANPD', async () => {
    const root = await render(Privacy);
    const rights = textOf(root.querySelector('#direitos'));
    for (const right of [
      'confirmar',
      'receber uma cópia',
      'corrigir',
      'anonimizar, bloquear ou apagar',
      'retirar o consentimento',
      'saber com quem',
      'portabilidade',
      'opor-se',
      'pedir revisão',
      'até 15 dias',
    ]) {
      expect(rights).toContain(right);
    }
    expect(root.querySelector('#direitos a[href^="https://www.gov.br/anpd/"]')).not.toBeNull();
  });
});

describe('Conteúdo dos Termos de Uso', () => {
  it('deixa claro que os presentes são simbólicos e não há entrega', async () => {
    const root = await render(Terms);
    expect(textOf(root.querySelector('[data-testid="symbolic-notice"]'))).toContain(
      'Todos os itens da lojinha são presentes simbólicos em dinheiro. ' +
        'Não há venda nem entrega física de mercadorias.',
    );
    expect(textOf(root.querySelector('#natureza'))).toContain('29 de maio de 2027');
  });

  it('explica o valor livre, os níveis de recado e a moderação', async () => {
    const root = await render(Terms);
    expect(textOf(root.querySelector('#pagamento'))).toContain('pelo menos R$ 5,00');
    const messages = textOf(root.querySelector('#recados'));
    expect(messages).toContain('Deixar um recado é opcional');
    expect(messages).toContain('Recado Comum, R$ 1,00');
    expect(messages).toContain('Recado Imortal Dourado, R$ 50,00');
    expect(messages).toContain('Modo Lendário, R$ 100,00');
    expect(messages).toMatch(/ocultar ou apagar.*ilícito ou ofensivo.*direitos de terceiros/);
  });

  it('diz quando há estorno e como pedir', async () => {
    const root = await render(Terms);
    const refund = textOf(root.querySelector('#estorno'));
    expect(refund).toContain('pagamento em duplicidade');
    expect(refund).toContain('falha do site ou do pagamento');
    expect(refund).toContain('até 15 dias');
    expect(root.querySelector('#estorno a[href="mailto:privacidade@example.com"]')).not.toBeNull();
  });
});
