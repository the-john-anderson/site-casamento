import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { EVENT_SOURCE_FACTORY } from '../../core/api/order-watcher';
import { AudioService } from '../../core/audio/audio-service';
import { SilentAudio } from '../../core/audio/silent-audio';
import { cents } from '../../core/money/money';
import { ActiveOrderStore } from '../../core/state/active-order.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { FakeEventSource } from '../../testing/fake-event-source';
import { catalogJson, ORDER_ID, orderJson, problemJson } from '../../testing/fixtures';
import { LATE_CODE_MS, OrderStatus } from './order-status';
import { pixDeadline } from './pix-deadline';

const ORDER_URL = `/api/orders/${ORDER_ID}`;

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

  async function open(order: object, sandbox = true): Promise<void> {
    fixture = TestBed.createComponent(OrderStatus);
    fixture.componentRef.setInput('id', ORDER_ID);
    root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    TestBed.tick();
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

  it('Pix: QR, cópia e, quando cai, Level Up com fanfarra e Mochila vazia', async () => {
    const fanfare = vi.spyOn(TestBed.inject(SilentAudio), 'playLevelUp');
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    TestBed.inject(MochilaStore).put('sofa-soneca', cents(32_000));
    TestBed.inject(ActiveOrderStore).track(ORDER_ID);
    await open(orderJson);
    expect(root.querySelector('.qr img')?.getAttribute('src')).toBe(
      'data:image/png;base64,iVBORw0KGgo=',
    );
    expect(TestBed.inject(MochilaStore).count()).toBe(1);

    stream?.emitStatus('paid');
    await settle();
    http.expectOne(ORDER_URL).flush({ ...orderJson, status: 'paid', pix: null });
    await settle();
    expect(root.querySelector('h1')?.textContent).toContain('Level Up!');
    expect(root.textContent).toContain('Hall da Fama');
    expect(fanfare).toHaveBeenCalledOnce();
    expect(TestBed.inject(MochilaStore).isEmpty()).toBe(true);
  });

  it('pedido pago já visto: sem fanfarra e sem mexer na Mochila nova', async () => {
    const fanfare = vi.spyOn(TestBed.inject(SilentAudio), 'playLevelUp');
    TestBed.inject(MochilaStore).put('sofa-soneca', cents(32_000));
    await open({ ...orderJson, status: 'paid', pix: null });
    expect(root.textContent).toContain('Level Up!');
    expect(fanfare).not.toHaveBeenCalled();
    expect(TestBed.inject(MochilaStore).count()).toBe(1);
  });

  it('vindo do checkout, o foco vai para o título; recarregando, não', async () => {
    await open(orderJson);
    expect(document.activeElement).toBe(document.body);
    fixture.destroy();

    TestBed.inject(Router).navigated = true;
    fixture = TestBed.createComponent(OrderStatus);
    fixture.componentRef.setInput('id', ORDER_ID);
    root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    TestBed.tick();
    http.expectOne(ORDER_URL).flush(orderJson);
    await settle();
    expect(document.activeElement).toBe(root.querySelector('h1'));
    expect(document.activeElement?.textContent).toContain('Falta só o Pix');
  });

  it('Pix sem código: depois de um minuto oferece voltar à Mochila para gerar outro', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    TestBed.inject(ActiveOrderStore).track(ORDER_ID);
    fixture = TestBed.createComponent(OrderStatus);
    fixture.componentRef.setInput('id', ORDER_ID);
    root = fixture.nativeElement as HTMLElement;
    TestBed.tick();
    http.expectOne(ORDER_URL).flush({ ...orderJson, pix: null });
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
    stream?.emitStatus('pending');
    expect(root.textContent).toContain('aparece aqui em instantes');

    await vi.advanceTimersByTimeAsync(LATE_CODE_MS);
    TestBed.tick();
    expect(root.textContent).not.toContain('em instantes');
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

  it('fora do sandbox não há botão de simular', async () => {
    await open(orderJson, false);
    expect(root.textContent).not.toContain('Simular');
  });

  it('cartão pendente avisa para não pagar de novo', async () => {
    await open({ ...orderJson, method: 'credit_card', pix: null });
    expect(root.textContent).toContain('Não precisa pagar de novo');
  });

  it.each([
    ['declined', 'O pagamento não passou', '/mochila'],
    ['expired', 'O Pix fugiu!', '/mochila'],
    ['refunded', 'Pagamento devolvido', '/#lojinha'],
  ])('%s: explica e mostra a saída', async (status, title, href) => {
    TestBed.inject(ActiveOrderStore).track(ORDER_ID);
    await open({ ...orderJson, status, pix: null });
    expect(root.querySelector('h1')?.textContent).toBe(title);
    expect(root.querySelector('pm-pixel-frame a')?.getAttribute('href')).toBe(href);
    expect(TestBed.inject(ActiveOrderStore).id()).toBeNull();
  });

  it('pedido de outro navegador: mensagem calma e o marcador some', async () => {
    TestBed.inject(ActiveOrderStore).track(ORDER_ID);
    fixture = TestBed.createComponent(OrderStatus);
    fixture.componentRef.setInput('id', ORDER_ID);
    root = fixture.nativeElement as HTMLElement;
    TestBed.tick();
    http
      .expectOne(ORDER_URL)
      .flush(problemJson('not-found', 404), { status: 404, statusText: 'Erro' });
    await settle();
    expect(root.textContent).toContain('Pedido não encontrado');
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
