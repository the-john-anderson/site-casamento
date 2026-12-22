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
