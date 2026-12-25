import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';

import { provideAudio } from '../../core/audio/provide-audio';
import { MURAL_ID, muralEntryJson, ORDER_ID, problemJson } from '../../testing/fixtures';
import { Admin } from './admin';

const XSS = '<img src=x onerror="window.pwned=1">';
const summaryJson = {
  paid_total: '1370.00',
  gifts_total: '1320.00',
  immortal_total: '50.00',
  paid_orders: 3,
  pending_orders: 1,
  refunded_orders: 0,
  items: [
    { item_id: 'kit-ifood', name: 'Kit Emergência', total: '40.00', contributions: 1 },
    { item_id: 'sofa-soneca', name: 'Sofá', total: '1280.00', contributions: 2 },
  ],
};
const adminOrderJson = {
  id: ORDER_ID,
  status: 'paid',
  nickname: XSS,
  payer_name: 'Maria Convidada',
  payer_email: 'maria@example.com',
  message: XSS,
  immortal_tier: 'gold',
  total: '370.00',
  method: 'credit_card',
  installments: 3,
  lines: [{ item_id: 'sofa-soneca', name: 'Sofá', amount: '320.00', percent: '12.50' }],
  created_at: '2027-01-01T12:00:00Z',
  paid_at: null,
  privacy_version: '2026-12-24',
  privacy_accepted_at: '2027-01-01T12:00:00Z',
  anonymized_at: null,
};
const erasedOrderJson = {
  ...adminOrderJson,
  nickname: null,
  payer_name: null,
  payer_email: null,
  message: null,
  anonymized_at: '2027-06-01T15:00:00Z',
};
const entryJson = { ...muralEntryJson, hidden: false, order_id: ORDER_ID };

describe('Admin', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<Admin>;
  let root: HTMLElement;

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function flush(url: string, body: object, status = 200): Promise<void> {
    const request: TestRequest = http.expectOne(url);
    request.flush(body, { status, statusText: String(status) });
    await settle();
  }

  async function click(text: string): Promise<void> {
    const found = Array.from(root.querySelectorAll('button')).find((element) =>
      element.textContent.includes(text),
    );
    if (!found) {
      throw new Error(`Não achei "${text}"`);
    }
    found.click();
    await fixture.whenStable();
  }

  async function openView(label: string, url: string, body: object): Promise<void> {
    await flush('/api/admin/summary', summaryJson);
    await click(label);
    await flush(url, body);
  }

  const muralUrl = '/api/admin/mural?limit=25';
  const isHidden = (): boolean => root.querySelector('[data-entry].hidden-entry') !== null;

  beforeEach(async () => {
    HTMLDialogElement.prototype.showModal = function (): void {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (): void {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideAudio()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Admin);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => {
    http.verify();
  });

  it('mostra os totais e os presentes do maior para o menor', async () => {
    await flush('/api/admin/summary', summaryJson);
    expect(root.textContent).toContain('R$\u00a01.370,00');
    const rows = Array.from(root.querySelectorAll('tbody tr'), (row) => row.textContent);
    expect(rows[0]).toContain('Sofá');
    expect(rows[0]).toContain('R$\u00a01.280,00');
    expect(rows[1]).toContain('Kit Emergência');
    expect(root.querySelector<HTMLElement>('.bar')?.style.width).toBe('100%');
  });

  it('sem sessão, explica o Cloudflare Access e recarrega por navegação completa', async () => {
    await flush('/api/admin/summary', problemJson('unauthorized', 401), 401);
    const alert = root.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Cloudflare Access');
    expect(alert?.textContent).toContain('Detalhe de unauthorized.');
    const link = alert?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/admin');
    // Quem intercepta cliques para o roteador é o routerLink: aqui o navegador precisa navegar.
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    root.addEventListener('click', (bubbled) => {
      expect(bubbled.defaultPrevented).toBe(false);
      bubbled.preventDefault();
    });
    link?.dispatchEvent(event);
    expect.assertions(4);
  });

  it('em outra falha, tenta de novo sem sair da página', async () => {
    await flush('/api/admin/summary', problemJson('internal', 500), 500);
    expect(root.textContent).toContain('req-1');
    await click('Tentar de novo');
    await flush('/api/admin/summary', summaryJson);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it('lista as contribuições, abre os detalhes como texto e pagina', async () => {
    await openView('Contribuições', '/api/admin/orders?limit=25', {
      orders: [adminOrderJson],
      next_before: ORDER_ID,
    });
    expect(root.textContent).toContain('Cartão em 3x');
    expect(root.textContent).not.toContain('maria@example.com');
    await click('Detalhes');
    expect(root.querySelector('[aria-expanded="true"]')).not.toBeNull();
    expect(root.textContent).toContain('maria@example.com');
    expect(root.textContent).toContain('12,5%');
    expect(root.querySelector('.message')?.textContent).toBe(XSS);
    expect(root.querySelector('img[src="x"]')).toBeNull();
    await click('Fechar');
    expect(root.textContent).not.toContain('maria@example.com');

    await click('Carregar mais');
    await flush(`/api/admin/orders?before=${ORDER_ID}&limit=25`, {
      orders: [
        {
          ...adminOrderJson,
          id: MURAL_ID,
          nickname: 'Zé',
          method: 'pix',
          installments: 1,
          message: null,
        },
      ],
      next_before: null,
    });
    expect(root.querySelectorAll('tr.summary')).toHaveLength(2);
    expect(root.textContent).toContain('Pix');
    expect(root.textContent).not.toContain('Carregar mais');
  });

  it('mostra o aceite e os pedidos sem recado, sem apelido e com os dados já apagados', async () => {
    const [noMessageId, noNicknameId, erasedId] = ['a', 'b', 'c'].map(
      (digit) => `0198c5e2-0000-7000-8000-${digit.repeat(12)}`,
    );
    await openView('Contribuições', '/api/admin/orders?limit=25', {
      orders: [
        {
          ...adminOrderJson,
          id: noMessageId,
          nickname: null,
          message: null,
          immortal_tier: 'none',
          payer_name: 'Carlos Sem Recado',
          privacy_version: null,
          privacy_accepted_at: null,
        },
        {
          ...adminOrderJson,
          id: noNicknameId,
          nickname: null,
          payer_name: 'Ana Sem Apelido',
          immortal_tier: 'common',
        },
        { ...erasedOrderJson, id: erasedId },
      ],
      next_before: null,
    });
    const open = async (id: string | undefined): Promise<Element | null> => {
      const row = root.querySelector(`[data-order="${id ?? ''}"]`);
      row?.querySelector<HTMLButtonElement>('.toggle button')?.click();
      await fixture.whenStable();
      return row;
    };
    const acceptance = (row: Element | null): string | undefined =>
      row?.querySelector('[data-testid="privacy-acceptance"]')?.textContent.trim();

    const noMessage = await open(noMessageId);
    expect(noMessage?.querySelector('th')?.textContent).toContain('Carlos Sem Recado');
    expect(noMessage?.querySelector('th')?.textContent).toContain('Sem recado');
    expect(acceptance(noMessage)).toBe('Pedido anterior ao registro do aceite');

    const noNickname = await open(noNicknameId);
    expect(noNickname?.querySelector('th')?.textContent).toContain('Ana Sem Apelido');
    expect(noNickname?.querySelector('th')?.textContent).toContain('Recado como Anônimo');
    expect(noNickname?.textContent).toContain('Recado Comum');
    expect(acceptance(noNickname)).toMatch(/^Versão 2026-12-24, em 01\/01\/2027/);

    const erased = await open(erasedId);
    expect(erased?.querySelector('th')?.textContent).toContain('Dados apagados');
    expect(erased?.querySelector('th')?.textContent).toContain('Pedido cccccccccccc');
    expect(erased?.textContent).toContain('R$\u00a0370,00');
    expect(erased?.querySelector('[data-testid="anonymized-at"]')?.textContent).toContain(
      'Apagados em 01/06/2027',
    );
    expect(erased?.textContent).not.toContain('E-mail');
    expect(erased?.textContent).not.toContain('null');
    expect(erased?.querySelector('[data-testid="anonymize-order"]')).toBeNull();
  });

  describe('apagar os dados pessoais de um pedido', () => {
    const eraseUrl = `/api/admin/orders/${ORDER_ID}/personal-data`;

    async function openOrder(overrides: object = {}): Promise<void> {
      await openView('Contribuições', '/api/admin/orders?limit=25', {
        orders: [{ ...adminOrderJson, ...overrides }],
        next_before: null,
      });
      await click('Detalhes');
    }

    async function confirmErasure(): Promise<void> {
      await click('Apagar dados pessoais');
      await click('Apagar de vez');
    }

    const problem = (): HTMLElement | null =>
      root.querySelector<HTMLElement>('[data-testid="anonymize-error"]');

    it('explica o que some, o que fica e o que não alcança antes de pedir ao servidor', async () => {
      await openOrder();
      await click('Apagar dados pessoais');
      http.expectNone(eraseUrl);

      const dialog = root.querySelector('dialog');
      expect(dialog?.open).toBe(true);
      expect(dialog?.textContent).toContain(XSS);
      expect(dialog?.querySelector('img')).toBeNull();
      expect(dialog?.textContent).toContain('Não tem volta.');
      const headings = Array.from(dialog?.querySelectorAll('h3') ?? [], (h3) => h3.textContent);
      expect(headings).toEqual([
        'Será apagado do site',
        'Continua no site, sem o nome',
        'Este botão não alcança',
      ]);
      expect(dialog?.textContent).toContain('somem sozinhas em 30 dias');

      await click('Cancelar');
      expect(dialog?.open).toBe(false);
      http.expectNone(eraseUrl);
      expect(root.textContent).toContain('maria@example.com');
    });

    it('só muda a tela quando o servidor confirma, anuncia e mantém o foco no pedido', async () => {
      await openOrder();
      root.querySelector<HTMLElement>('[data-testid="anonymize-order"]')?.focus();
      await confirmErasure();
      expect(root.textContent).toContain('maria@example.com');
      const button = root.querySelector('[data-testid="anonymize-order"]');
      expect(button?.getAttribute('aria-busy')).toBe('true');

      const request = http.expectOne(eraseUrl);
      expect(request.request.method).toBe('DELETE');
      request.flush(erasedOrderJson);
      await settle();

      expect(root.textContent).not.toContain('maria@example.com');
      expect(root.textContent).not.toContain('Maria Convidada');
      expect(root.querySelector('[data-order] th')?.textContent).toContain('Dados apagados');
      expect(root.querySelector('[data-testid="anonymize-order"]')).toBeNull();
      expect(root.querySelector('app-admin-orders [role="status"]')?.textContent).toMatch(
        /^Dados pessoais apagados do pedido [\da-f]{12}\.$/,
      );
      expect(document.activeElement).toBe(root.querySelector('.toggle button'));
    });

    it('explica que um pedido à espera de pagamento ainda não pode ser apagado', async () => {
      await openOrder({ status: 'pending' });
      expect(root.querySelector('.erase')?.textContent).toContain('ainda espera pagamento');
      await confirmErasure();
      await flush(eraseUrl, problemJson('order-pending', 409), 409);

      expect(problem()?.textContent).toContain('Nada foi apagado');
      expect(problem()?.querySelector('a')).toBeNull();
      expect(root.textContent).toContain('maria@example.com');
    });

    it('em outra falha, diz que não houve confirmação e deixa tentar de novo', async () => {
      await openOrder();
      await confirmErasure();
      await flush(eraseUrl, problemJson('unauthorized', 401), 401);
      expect(problem()?.textContent).toContain('A exclusão não foi confirmada.');
      expect(problem()?.textContent).toContain('Detalhe de unauthorized.');
      expect(problem()?.querySelector('a')?.getAttribute('href')).toBe('/admin');
      expect(root.textContent).toContain('maria@example.com');

      await confirmErasure();
      expect(problem()).toBeNull();
      await flush(eraseUrl, erasedOrderJson);
      expect(problem()).toBeNull();
      expect(root.querySelector('[data-order] th')?.textContent).toContain('Dados apagados');
    });
  });

  it('oculta só depois de confirmar, já mudando a tela', async () => {
    await openView('Mural', muralUrl, { entries: [entryJson], next_before: null });
    await click('Ocultar');
    http.expectNone(`/api/admin/mural/${MURAL_ID}`);
    expect(root.querySelector('dialog')?.open).toBe(true);
    await click('Deixar no mural');
    expect(isHidden()).toBe(false);

    await click('Ocultar');
    await click('Ocultar do mural');
    expect(isHidden()).toBe(true);
    const request = http.expectOne(`/api/admin/mural/${MURAL_ID}`);
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ hidden: true });
    request.flush({ ...entryJson, hidden: true });
    await settle();
    expect(isHidden()).toBe(true);
    expect(root.textContent).toContain('oculto do mural');

    await click('Mostrar de novo');
    expect(isHidden()).toBe(false);
    await flush(`/api/admin/mural/${MURAL_ID}`, entryJson);
    expect(isHidden()).toBe(false);
  });

  it('desfaz a mudança e explica quando o servidor recusa', async () => {
    await openView('Mural', muralUrl, {
      entries: [{ ...entryJson, tier: 'legendary' }],
      next_before: null,
    });
    await click('Ocultar');
    expect(root.querySelector('dialog')?.textContent).toContain('Recado Imortal');
    await click('Ocultar do mural');
    expect(isHidden()).toBe(true);
    await flush(`/api/admin/mural/${MURAL_ID}`, problemJson('unauthorized', 401), 401);
    expect(isHidden()).toBe(false);
    const alert = root.querySelector('[data-entry] [role="alert"]');
    expect(alert?.textContent).toContain('Detalhe de unauthorized.');
    expect(alert?.querySelector('a')?.getAttribute('href')).toBe('/admin');
  });
});
