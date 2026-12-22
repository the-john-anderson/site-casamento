import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { provideAudio } from '../../core/audio/provide-audio';
import { cents } from '../../core/money/money';
import { ActiveOrderStore } from '../../core/state/active-order.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { catalogJson, ORDER_ID, orderJson, problemJson } from '../../testing/fixtures';
import { Mochila } from './mochila';

const PAYER = { 'full-name': 'Maria Teste', cpf: '52998224725', email: 'maria@example.com' };
const CARD = {
  'card-number': '4000000000000002',
  'card-holder': 'MARIA TESTE',
  'card-expiry': '0540',
  'card-cvv': '123',
  'postal-code': '01310100',
  'address-number': '100',
  phone: '11999998888',
};

describe('checkout da Mochila', () => {
  let fixture: ComponentFixture<Mochila>;
  let root: HTMLElement;
  let http: HttpTestingController;

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
  }

  function queryAs<T extends HTMLElement>(selector: string, type: new () => T): T {
    const element = root.querySelector(selector);
    if (!(element instanceof type)) {
      throw new Error(`Não achei ${selector}`);
    }
    return element;
  }

  const query = (selector: string): HTMLElement => queryAs(selector, HTMLElement);

  function control(testId: string): HTMLInputElement | HTMLTextAreaElement {
    const field = query(`[data-testid=${testId}] :is(input, textarea)`);
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      return field;
    }
    throw new Error(`${testId} não é um campo`);
  }
  const problems = (): HTMLElement => query('[data-testid=problems]');

  async function fill(values: Readonly<Record<string, string>>): Promise<void> {
    for (const [testId, value] of Object.entries(values)) {
      const input = control(testId);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await settle();
  }

  async function pay(): Promise<void> {
    query('#checkout').dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  }

  async function chooseCard(): Promise<void> {
    query('input[name=method][value=credit_card]').click();
    await settle();
  }

  const keyOf = (request: TestRequest): string | null =>
    request.request.headers.get('Idempotency-Key');
  const bodyOf = (request: TestRequest): Record<string, unknown> =>
    request.request.body as Record<string, unknown>;

  async function open(amount = 32_000): Promise<void> {
    const mochila = TestBed.inject(MochilaStore);
    mochila.restore();
    mochila.put('sofa-soneca', cents(amount));
    fixture = TestBed.createComponent(Mochila);
    root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    TestBed.tick();
    http.expectOne('/api/catalog').flush(catalogJson);
    await settle();
  }

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAudio(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  it('mascara, envia sem máscara e leva ao pedido sem esvaziar a Mochila', async () => {
    await open();
    await fill({ nickname: ' Tia do Pavê ', message: 'Oi', ...PAYER });
    expect(control('cpf').value).toBe('529.982.247-25');
    await pay();
    const request = http.expectOne('/api/orders');
    expect(bodyOf(request)).toEqual({
      nickname: 'Tia do Pavê',
      message: 'Oi',
      immortal_tier: 'none',
      lines: [{ item_id: 'sofa-soneca', amount: '320.00' }],
      payer: { full_name: 'Maria Teste', cpf: '52998224725', email: 'maria@example.com' },
      payment: { method: 'pix' },
    });
    request.flush(orderJson, { status: 201, statusText: 'Created' });
    await settle();
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/pedido', ORDER_ID]);
    expect(TestBed.inject(ActiveOrderStore).id()).toBe(ORDER_ID);
    expect(TestBed.inject(MochilaStore).count()).toBe(1);
  });

  it('clique duplo manda um pedido só', async () => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    const form = query('#checkout');
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    await pay();
    http.expectOne('/api/orders').flush(orderJson);
    await settle();
  });

  it('formulário vazio: resumo com foco, erros nos campos e nenhum envio', async () => {
    await open();
    await pay();
    expect(document.activeElement).toBe(problems());
    expect(problems().querySelectorAll('li')).toHaveLength(4);
    expect(control('cpf').getAttribute('aria-invalid')).toBe('true');
    problems().querySelector<HTMLButtonElement>('li button')?.click();
    expect(document.activeElement).toBe(control('nickname'));

    await chooseCard();
    expect(control('card-number').getAttribute('aria-invalid')).toBeNull();
  });

  it('queda de rede repete a mesma chave; conteúdo novo ganha outra', async () => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    await pay();
    const first = http.expectOne('/api/orders');
    first.error(new ProgressEvent('error'));
    await settle();
    expect(problems().textContent).toContain('não cobra duas vezes');
    expect(document.activeElement).toBe(problems());

    await pay();
    const second = http.expectOne('/api/orders');
    expect(keyOf(second)).toBe(keyOf(first));
    expect(bodyOf(second)).toEqual(bodyOf(first));
    second.flush(problemJson('payment-unavailable', 503), { status: 503, statusText: 'Erro' });
    await settle();

    await fill({ nickname: 'Tio' });
    await pay();
    const third = http.expectOne('/api/orders');
    expect(keyOf(third)).not.toBe(keyOf(first));
    third.flush(orderJson);
    await settle();
  });

  it('cartão recusado: limpa o cartão, troca a chave e oferece Pix', async () => {
    await open();
    await chooseCard();
    await fill({ nickname: 'Tia', ...PAYER, ...CARD });
    const select = queryAs('#parcelas', HTMLSelectElement);
    select.value = '3';
    select.dispatchEvent(new Event('change'));
    await settle();
    await pay();
    const first = http.expectOne('/api/orders');
    expect(bodyOf(first)['payment']).toEqual({
      method: 'credit_card',
      installments: 3,
      card: {
        holder_name: 'MARIA TESTE',
        number: '4000000000000002',
        expiry_month: '05',
        expiry_year: '2040',
        cvv: '123',
      },
      billing: { postal_code: '01310100', address_number: '100', phone: '11999998888' },
    });
    first.flush(problemJson('payment-declined', 402), { status: 402, statusText: 'Erro' });
    await settle();
    expect(problems().textContent).toContain('Nada foi cobrado');
    expect(document.activeElement).toBe(problems());
    expect(control('card-number').value).toBe('');
    expect(control('card-cvv').value).toBe('');
    expect(control('cpf').value).toBe('529.982.247-25');

    await fill(CARD);
    await pay();
    const second = http.expectOne('/api/orders');
    expect(bodyOf(second)).toEqual(bodyOf(first));
    expect(keyOf(second)).not.toBe(keyOf(first));
    second.flush(problemJson('payment-declined', 402), { status: 402, statusText: 'Erro' });
    await settle();
    problems().querySelector<HTMLButtonElement>('button')?.click();
    await settle();
    expect(root.querySelector('[data-testid=card-number]')).toBeNull();
  });

  it('erro do servidor aparece no campo certo e some ao editar', async () => {
    await open();
    await fill({ nickname: 'Tia', message: 'veja exemplo.com', ...PAYER });
    await pay();
    http.expectOne('/api/orders').flush(
      problemJson('message-rejected', 422, {
        errors: [{ field: 'message', message: 'Links não são permitidos no mural.' }],
      }),
      { status: 422, statusText: 'Erro' },
    );
    await settle();
    expect(query('[data-testid=message]').textContent).toContain('Links não são permitidos');
    await fill({ message: 'Felicidades!' });
    expect(query('[data-testid=message]').textContent).not.toContain('Links não são permitidos');
    await pay();
    http.expectOne('/api/orders').flush(orderJson);
    await settle();
  });

  it('erro sem campo na tela vira aviso geral, sem travar o reenvio', async () => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    await pay();
    http.expectOne('/api/orders').flush(
      problemJson('installments-invalid', 422, {
        errors: [{ field: 'payment.installments', message: 'O parcelamento vai até 6x.' }],
      }),
      { status: 422, statusText: 'Erro' },
    );
    await settle();
    expect(problems().textContent).toContain('O parcelamento vai até 6x.');
    await pay();
    http.expectOne('/api/orders').flush(orderJson);
    await settle();
  });

  it('recado imortal exige recado e só então entra no total', async () => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    query('input[name=immortal-tier][value=gold]').click();
    await settle();
    expect(query('[data-testid=total]').textContent).toBe('R$\u00a0320,00');
    await pay();
    expect(problems().textContent).toContain('primeiro escreva o recado');
    await fill({ message: 'Para sempre!' });
    expect(query('[data-testid=total]').textContent).toBe('R$\u00a0370,00');
  });

  it('abaixo do piso explica quanto falta e não envia', async () => {
    await open(300);
    await fill({ nickname: 'Tia', ...PAYER });
    expect(query('.floor').textContent).toContain('Faltam R$\u00a02,00');
    await pay();
    expect(problems().textContent).toContain('R$\u00a05,00');
  });

  it('oferece um item barato uma vez só', async () => {
    await open();
    const offer = (): HTMLElement | null => root.querySelector('[data-testid=upsell]');
    expect(offer()?.textContent).toContain('Kit Emergência');
    offer()?.querySelectorAll<HTMLButtonElement>('button')[1]?.click();
    await settle();
    expect(offer()).toBeNull();
    expect(TestBed.inject(MochilaStore).count()).toBe(1);
  });

  it('máscara mantém o cursor depois do dígito editado', async () => {
    await open();
    await fill({ cpf: '52998224725' });
    const input = control('cpf');
    input.value = '5219.982.247-25';
    input.setSelectionRange(3, 3);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(input.value).toBe('521.998.224-72');
    expect(input.selectionStart).toBe(3);
  });
});
