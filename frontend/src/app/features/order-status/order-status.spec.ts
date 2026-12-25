import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { EVENT_SOURCE_FACTORY, POLL_INTERVAL_MS } from '../../core/api/order-watcher';
import { AudioService } from '../../core/audio/audio-service';
import { SilentAudio } from '../../core/audio/silent-audio';
import { cents } from '../../core/money/money';
import { ActiveOrderStore } from '../../core/state/active-order.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { FakeEventSource } from '../../testing/fake-event-source';
import {
  catalogJson,
  ORDER_ID,
  orderJson,
  problemJson,
  WITHOUT_MESSAGE,
} from '../../testing/fixtures';
import { jokesIn } from '../../testing/serious-text';
import { LATE_CODE_MS, OrderStatus } from './order-status';
import { pixDeadline } from './pix-deadline';

const ORDER_URL = `/api/orders/${ORDER_ID}`;
const NO_MESSAGE = { immortal_tier: 'none', immortal_total: '0.00', total: '320.00' };

describe('tela do pedido', () => {
  let fixture: ComponentFixture<OrderStatus>;
  let root: HTMLElement;
  let http: HttpTestingController;
  let stream: FakeEventSource | null;

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
  }

  function button(text: string): HTMLElement {
    const found = Array.from(root.querySelectorAll<HTMLElement>('button, a')).find((element) =>
      element.textContent.includes(text),
    );
    if (!found) {
      throw new Error(`Não achei "${text}"`);
    }
    return found;
  }

  const title = (): string => root.querySelector('h1')?.textContent.trim() ?? '';

  function create(): void {
    fixture = TestBed.createComponent(OrderStatus);
    fixture.componentRef.setInput('id', ORDER_ID);
    root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    TestBed.tick();
  }

  async function open(order: object, sandbox = true): Promise<void> {
    create();
    http
      .expectOne('/api/catalog')
      .flush({ ...catalogJson, payment: { ...catalogJson.payment, sandbox } });
    http.expectOne(ORDER_URL).flush(order);
    await settle();
  }

  beforeEach(() => {
    localStorage.clear();
    stream = null;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AudioService, useExisting: SilentAudio },
        {
          provide: EVENT_SOURCE_FACTORY,
          useValue: (url: string) => (stream = new FakeEventSource(url)),
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(MochilaStore).restore();
  });

  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('Pix: QR Code e, quando é pago, Level Up com os noivos, fanfarra e Mochila vazia', async () => {
    const fanfare = vi.spyOn(TestBed.inject(SilentAudio), 'play');
    TestBed.inject(MochilaStore).put('sofa-soneca', cents(32_000));
    TestBed.inject(ActiveOrderStore).track(ORDER_ID, WITHOUT_MESSAGE);
    await open(orderJson);
    expect(title()).toBe('Aguardando pagamento via Pix');
    expect(jokesIn(root.textContent)).toEqual([]);
    const qr = root.querySelector('.qr img');
    expect(qr?.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(qr?.getAttribute('alt')).toBe('QR Code do Pix');
    expect(TestBed.inject(MochilaStore).count()).toBe(1);

    stream?.emitStatus('paid');
    await settle();
    http.expectOne(ORDER_URL).flush({ ...orderJson, status: 'paid', pix: null });
    await settle();
    expect(title()).toContain('Pagamento confirmado! Level Up!');
    expect(root.querySelector('pm-couple')).not.toBeNull();
    expect(root.textContent).toContain('Hall da Fama');
    expect(fanfare).toHaveBeenCalledWith('level-up');
    expect(TestBed.inject(MochilaStore).isEmpty()).toBe(true);
  });

  it('copia o código Pix e, sem permissão, deixa o código selecionado', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await open(orderJson);
    button('Copiar código Pix').click();
    await settle();
    expect(writeText).toHaveBeenCalledWith('000201');
    expect(root.textContent).toContain('Código copiado. Cole em Pix Copia e Cola');

    writeText.mockRejectedValue(new Error('negado'));
    button('Código copiado').click();
    await settle();
    expect(document.activeElement).toBe(root.querySelector('#pix-code'));
    expect(root.textContent).toContain('O código está selecionado');
  });

  it('pagamento confirmado: valor, forma de pagamento e recibo em texto claro', async () => {
    await open({
      ...orderJson,
      status: 'paid',
      pix: null,
      method: 'credit_card',
      installments: 3,
    });
    const receipt = root.querySelector('pm-pixel-frame')?.textContent.replace(/\s+/g, ' ');
    expect(receipt).toContain('Pagamento confirmado');
    expect(receipt).toContain('R$ 370,00, pago no cartão de crédito em 3x sem juros.');
    expect(receipt).toContain('O recibo é enviado para o seu e-mail.');
    expect(root.textContent).not.toMatch(/nota fiscal/i);
  });

  it('sem recado, a confirmação não fala de mural nem leva a ele', async () => {
    await open({ ...orderJson, ...NO_MESSAGE, status: 'paid', pix: null });
    expect(root.textContent).toContain('R$\u00a0320,00');
    expect(root.textContent).not.toMatch(/mural|recado|hall da fama/i);
    expect(root.querySelector('a[href="/#mural"]')).toBeNull();
  });

  it.each([
    ['common', 'Seu recado já está no mural dos noivos.'],
    ['gold', 'Seu recado já está no Hall da Fama do mural, com destaque dourado.'],
    ['legendary', 'Seu recado já está no Hall da Fama do mural, no Modo Lendário.'],
  ])('com recado %s, a confirmação diz onde ele está', async (tier, note) => {
    await open({ ...orderJson, status: 'paid', pix: null, immortal_tier: tier });
    expect(root.textContent).toContain(note);
    expect(root.querySelector('a[href="/#mural"]')).not.toBeNull();
  });

  it('pedido pago já visto: sem fanfarra e sem mexer na Mochila nova', async () => {
    const fanfare = vi.spyOn(TestBed.inject(SilentAudio), 'play');
    TestBed.inject(MochilaStore).put('sofa-soneca', cents(32_000));
    await open({ ...orderJson, status: 'paid', pix: null });
    expect(root.textContent).toContain('Level Up!');
    expect(fanfare).not.toHaveBeenCalledWith('level-up');
    expect(TestBed.inject(MochilaStore).count()).toBe(1);
  });

  it('vindo do checkout, o foco vai para o título; recarregando, não', async () => {
    await open(orderJson);
    expect(document.activeElement).toBe(document.body);
    fixture.destroy();

    TestBed.inject(Router).navigated = true;
    create();
    http.expectOne(ORDER_URL).flush(orderJson);
    await settle();
    expect(document.activeElement).toBe(root.querySelector('h1'));
    expect(document.activeElement?.textContent).toContain('Aguardando pagamento via Pix');
  });

  it('Pix sem código: depois de um minuto oferece voltar à Mochila para gerar outro', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    TestBed.inject(ActiveOrderStore).track(ORDER_ID, WITHOUT_MESSAGE);
    create();
    http.expectOne(ORDER_URL).flush({ ...orderJson, pix: null });
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
    stream?.emitStatus('pending');
    expect(root.textContent).toContain('aparecerá aqui em instantes');
    expect(jokesIn(root.textContent)).toEqual([]);

    await vi.advanceTimersByTimeAsync(LATE_CODE_MS);
    TestBed.tick();
    expect(root.textContent).not.toContain('em instantes');
    expect(jokesIn(root.textContent)).toEqual([]);
    button('Voltar à Mochila').click();
    expect(navigate).toHaveBeenCalledWith(['/mochila']);
    expect(TestBed.inject(ActiveOrderStore).id()).toBeNull();
  });

  it('simula o pagamento só no sandbox', async () => {
    await open(orderJson);
    button('Simular pagamento').click();
    http.expectOne(`/api/dev/orders/${ORDER_ID}/confirm`).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    await settle();
    http.expectOne(ORDER_URL).flush({ ...orderJson, status: 'paid', pix: null });
    await settle();
    expect(root.textContent).toContain('Level Up!');
  });

  it('se a simulação falha, avisa com texto próprio', async () => {
    await open(orderJson);
    button('Simular pagamento').click();
    http
      .expectOne(`/api/dev/orders/${ORDER_ID}/confirm`)
      .flush(problemJson('internal', 500), { status: 500, statusText: 'Erro' });
    await settle();
    const alert = root.querySelector('[role=alert]')?.textContent;
    expect(alert).toBe('Não foi possível simular o pagamento. Tente novamente.');
  });

  it('fora do sandbox não há botão de simular', async () => {
    await open(orderJson, false);
    expect(root.textContent).not.toContain('Simular');
  });

  it('cartão pendente avisa para não pagar de novo', async () => {
    await open({ ...orderJson, method: 'credit_card', pix: null });
    expect(title()).toBe('Processando pagamento no cartão');
    expect(root.textContent).toContain('Não é necessário realizar um novo pagamento');
    expect(jokesIn(root.textContent)).toEqual([]);
  });

  it('consulta que falha: avisa em texto próprio, sem o do servidor, e segue tentando', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const joke = { detail: 'O caixa da lojinha está fora do ar.' };
    create();
    http
      .expectOne(ORDER_URL)
      .flush(problemJson('internal', 500, joke), { status: 500, statusText: 'Erro' });
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
    expect(title()).toBe('Acompanhamento do pedido');
    expect(root.textContent).toContain('Tentaremos novamente em instantes');
    expect(jokesIn(root.textContent)).toEqual([]);

    stream?.fail();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    http.expectOne(ORDER_URL).flush(orderJson);
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
    expect(title()).toBe('Aguardando pagamento via Pix');
    expect(root.textContent).not.toContain('Tentaremos novamente');
  });

  it('resposta que a tela não entende: não pede outro pagamento e deixa tentar de novo', async () => {
    await open({ ...orderJson, status: 'inventado' });
    expect(root.querySelector('[role=alert]')?.textContent).toContain('não pague novamente');
    button('Tentar novamente').click();
    http.expectOne(ORDER_URL).flush(orderJson);
    await settle();
    expect(title()).toBe('Aguardando pagamento via Pix');
  });

  it.each([
    ['declined', 'credit_card', 'Pagamento não autorizado', '/mochila'],
    ['expired', 'pix', 'Prazo do Pix expirado', '/mochila'],
    ['expired', 'credit_card', 'Pagamento não confirmado', '/mochila'],
    ['refunded', 'pix', 'Pagamento estornado', '/#lojinha'],
  ])('%s, %s: explica e mostra a saída', async (status, method, expected, href) => {
    TestBed.inject(ActiveOrderStore).track(ORDER_ID, WITHOUT_MESSAGE);
    await open({ ...orderJson, status, method, pix: null });
    expect(title()).toBe(expected);
    const ending = root.querySelector('[data-testid=order-ending]');
    if (status === 'expired') {
      expect(ending?.textContent.includes('código')).toBe(method === 'pix');
      if (method === 'pix') {
        expect(ending?.textContent).toContain('Não pague mais este código');
        expect(ending?.textContent).toContain('Se você já pagou, não pague de novo');
        expect(ending?.textContent).not.toMatch(/nada foi cobrado/i);
      }
    }
    expect(ending?.querySelector('a')?.getAttribute('href')).toBe(href);
    expect(jokesIn(ending?.textContent ?? '')).toEqual([]);
    expect(TestBed.inject(ActiveOrderStore).id()).toBeNull();
  });

  it('estorno só fala do recado quando havia um', async () => {
    await open({ ...orderJson, status: 'refunded', pix: null });
    expect(root.textContent).toContain('O recado deste pedido foi removido do mural.');
    fixture.destroy();

    create();
    http.expectOne(ORDER_URL).flush({ ...orderJson, ...NO_MESSAGE, status: 'refunded', pix: null });
    await settle();
    expect(title()).toBe('Pagamento estornado');
    expect(root.textContent).not.toMatch(/recado|mural/i);
  });

  it('pedido de outro navegador: mensagem clara e o marcador some', async () => {
    TestBed.inject(ActiveOrderStore).track(ORDER_ID, WITHOUT_MESSAGE);
    create();
    http
      .expectOne(ORDER_URL)
      .flush(problemJson('not-found', 404), { status: 404, statusText: 'Erro' });
    await settle();
    expect(title()).toBe('Pedido não encontrado');
    expect(jokesIn(root.textContent)).toEqual([]);
    expect(TestBed.inject(ActiveOrderStore).id()).toBeNull();
  });
});

describe('pixDeadline', () => {
  const now = Date.parse('2026-12-22T15:00:00Z');

  it.each([
    ['2026-12-23T02:59:00Z', 'hoje, às 23:59'],
    ['2026-12-23T03:00:00Z', 'amanhã (23/12), às 00:00'],
    ['2026-12-30T12:00:00Z', '30/12, às 09:00'],
    ['2026-12-22T15:00:00Z', null],
  ])('%s: %s', (expiresAt, text) => {
    expect(pixDeadline(expiresAt, now)).toBe(text);
  });
});
