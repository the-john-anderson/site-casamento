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
import { PaymentAttemptStore } from '../../core/state/payment-attempt.store';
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

  async function loseAnswer(): Promise<TestRequest> {
    const request = http.expectOne('/api/orders');
    request.error(new ProgressEvent('error'));
    await settle();
    return request;
  }

  async function fail(
    request: TestRequest,
    slug: string,
    status: number,
    extra: object = {},
  ): Promise<void> {
    request.flush(problemJson(slug, status, extra), { status, statusText: 'Erro' });
    await settle();
  }

  const installments = (): HTMLSelectElement => queryAs('#parcelas', HTMLSelectElement);
  const installmentCounts = (selector = 'option'): readonly number[] =>
    Array.from(installments().querySelectorAll<HTMLOptionElement>(selector), ({ value }) =>
      Number(value),
    );

  async function chooseInstallments(count: number): Promise<void> {
    installments().value = String(count);
    installments().dispatchEvent(new Event('change'));
    await settle();
  }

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

  function configure(): void {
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
  }

  beforeEach(() => {
    localStorage.clear();
    configure();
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

  it('sem resposta, a chave vale até para conteúdo novo; só a escolha explícita troca', async () => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    await pay();
    const first = await loseAnswer();
    expect(problems().textContent).toContain('não cobra duas vezes');
    expect(document.activeElement).toBe(problems());

    await pay();
    const second = http.expectOne('/api/orders');
    expect(keyOf(second)).toBe(keyOf(first));
    expect(bodyOf(second)).toEqual(bodyOf(first));
    await fail(second, 'payment-unavailable', 503);

    await fill({ nickname: 'Tio' });
    await pay();
    const third = http.expectOne('/api/orders');
    expect(keyOf(third)).toBe(keyOf(first));
    await fail(third, 'idempotency-conflict', 409);
    expect(problems().textContent).toContain('pode ter sido cobrada');
    expect(problems().textContent).toContain('Confira o aplicativo do banco');
    expect(document.activeElement).toBe(problems());

    // Insistir no botão de pagar não é escolher: continua barrado.
    await pay();
    const fourth = http.expectOne('/api/orders');
    expect(keyOf(fourth)).toBe(keyOf(first));
    await fail(fourth, 'idempotency-conflict', 409);

    query('[data-testid=pay-anyway]').click();
    await settle();
    const fifth = http.expectOne('/api/orders');
    expect(keyOf(fifth)).not.toBe(keyOf(first));
    fifth.flush(orderJson);
    await settle();
    expect(TestBed.inject(PaymentAttemptStore).unresolved()).toBe(false);
  });

  it('depois do 409, os dados de antes recuperam o pedido com a mesma chave', async () => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    await pay();
    const first = await loseAnswer();
    await fill({ nickname: 'Tio' });
    await pay();
    await fail(http.expectOne('/api/orders'), 'idempotency-conflict', 409);
    await fill({ nickname: 'Tia' });
    await pay();
    const recovered = http.expectOne('/api/orders');
    expect(keyOf(recovered)).toBe(keyOf(first));
    expect(bodyOf(recovered)).toEqual(bodyOf(first));
    recovered.flush(orderJson);
    await settle();
  });

  it('escolher pagar de novo com campo inválido não abre mão da chave', async () => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    await pay();
    const first = await loseAnswer();
    await fill({ nickname: 'Tio' });
    await pay();
    await fail(http.expectOne('/api/orders'), 'idempotency-conflict', 409);
    await fill({ cpf: '' });
    query('[data-testid=pay-anyway]').click();
    await settle();
    await fill({ cpf: PAYER.cpf });
    await pay();
    const next = http.expectOne('/api/orders');
    expect(keyOf(next)).toBe(keyOf(first));
    next.flush(orderJson);
    await settle();
  });

  it('recarregar sem resposta: avisa, repete a chave e não guarda dado nenhum', async () => {
    await open();
    await fill({ nickname: 'Tia', message: 'Oi', ...PAYER });
    await pay();
    const first = await loseAnswer();
    const saved = JSON.stringify(Object.entries(localStorage));
    expect(saved).toContain(keyOf(first));
    for (const secret of ['Tia', 'Oi', 'Maria', PAYER.cpf, '529.982', PAYER.email]) {
      expect(saved).not.toContain(secret);
    }

    fixture.destroy();
    TestBed.resetTestingModule();
    configure();
    await open();
    expect(query('[data-testid=unresolved]').textContent).toContain('Ela pode ter sido cobrada');
    await fill({ nickname: 'Tia', message: 'Oi', ...PAYER });
    await pay();
    const second = http.expectOne('/api/orders');
    expect(keyOf(second)).toBe(keyOf(first));
    expect(bodyOf(second)).toEqual(bodyOf(first));
    second.flush(orderJson);
    await settle();
    expect(root.querySelector('[data-testid=unresolved]')).toBeNull();
  });

  it('cartão sem resposta, depois Pix, depois o mesmo cartão: uma chave só', async () => {
    await open();
    await chooseCard();
    await fill({ nickname: 'Tia', ...PAYER, ...CARD });
    await pay();
    const first = await loseAnswer();

    query('input[name=method][value=pix]').click();
    await settle();
    expect(query('[data-testid=unresolved]').textContent).toContain('Ela pode ter sido cobrada');
    await pay();
    const pix = http.expectOne('/api/orders');
    expect(keyOf(pix)).toBe(keyOf(first));
    await fail(pix, 'idempotency-conflict', 409);

    await chooseCard();
    await pay();
    const again = http.expectOne('/api/orders');
    expect(keyOf(again)).toBe(keyOf(first));
    expect(bodyOf(again)).toEqual(bodyOf(first));
    again.flush({ ...orderJson, method: 'credit_card', pix: null });
    await settle();
  });

  it('erro de validação no meio não faz esquecer a tentativa sem resposta', async () => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    await pay();
    const first = await loseAnswer();
    await fill({ message: 'veja exemplo.com' });
    await pay();
    await fail(http.expectOne('/api/orders'), 'message-rejected', 422);
    await fill({ message: '' });
    await pay();
    const third = http.expectOne('/api/orders');
    expect(keyOf(third)).toBe(keyOf(first));
    third.flush(orderJson);
    await settle();
  });

  it('cartão fora do ar sem cobrar: o Pix segue direto, com chave nova', async () => {
    await open();
    await chooseCard();
    await fill({ nickname: 'Tia', ...PAYER, ...CARD });
    await pay();
    const card = http.expectOne('/api/orders');
    await fail(card, 'payment-unavailable', 503, { not_charged: true });
    expect(problems().textContent).toContain('Nada foi cobrado');
    expect(problems().textContent).not.toContain('não cobra duas vezes');
    expect(TestBed.inject(PaymentAttemptStore).unresolved()).toBe(false);

    problems().querySelector<HTMLButtonElement>('button')?.click();
    await settle();
    expect(root.querySelector('[data-testid=unresolved]')).toBeNull();
    await pay();
    const pix = http.expectOne('/api/orders');
    expect(bodyOf(pix)['payment']).toEqual({ method: 'pix' });
    expect(keyOf(pix)).not.toBe(keyOf(card));
    pix.flush(orderJson);
    await settle();
  });

  it('cartão em pausa sem cobrar: editar o pedido usa chave nova', async () => {
    await open();
    await chooseCard();
    await fill({ nickname: 'Tia', ...PAYER, ...CARD });
    await pay();
    const paused = http.expectOne('/api/orders');
    await fail(paused, 'rate-limited', 429, { not_charged: true });
    expect(problems().textContent).toContain('Muitas tentativas seguidas');
    expect(problems().textContent).not.toContain('não cobra duas vezes');
    await fill({ nickname: 'Tio' });
    await pay();
    const next = http.expectOne('/api/orders');
    expect(keyOf(next)).not.toBe(keyOf(paused));
    next.flush(orderJson);
    await settle();
  });

  it('not_charged também resolve a dúvida de um envio anterior com a mesma chave', async () => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    await pay();
    const lost = await loseAnswer();
    await pay();
    const settled = http.expectOne('/api/orders');
    expect(keyOf(settled)).toBe(keyOf(lost));
    await fail(settled, 'payment-unavailable', 503, { not_charged: true });
    expect(TestBed.inject(PaymentAttemptStore).unresolved()).toBe(false);
  });

  it.each([
    ['payment-unavailable', 503],
    ['rate-limited', 429],
  ])('%s sem not_charged é dúvida: a chave fica', async (slug, status) => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    await pay();
    const first = http.expectOne('/api/orders');
    await fail(first, slug, status);
    expect(problems().textContent).toContain('não cobra duas vezes');
    expect(problems().textContent).not.toContain('Nada foi cobrado');
    await fill({ nickname: 'Tio' });
    await pay();
    const second = http.expectOne('/api/orders');
    expect(keyOf(second)).toBe(keyOf(first));
    second.flush(orderJson);
    await settle();
  });

  it('sem número, as parcelas acima de 12x aparecem como só Visa e Mastercard', async () => {
    await open();
    await chooseCard();
    expect(query('.methods').textContent).toContain('Até 12x sem juros, 21x no Visa e Mastercard');
    expect(installmentCounts()).toHaveLength(21);
    const group = queryAs('#parcelas optgroup', HTMLOptGroupElement);
    expect(group.label).toBe('Só Visa e Mastercard');
    expect(installmentCounts('optgroup option')).toEqual([13, 14, 15, 16, 17, 18, 19, 20, 21]);
  });

  it('outra bandeira: volta para 12x, avisa e só muda de novo por escolha', async () => {
    await open();
    await chooseCard();
    const { 'card-number': visa, ...rest } = CARD;
    await fill({ nickname: 'Tia', ...PAYER, ...rest });
    await chooseInstallments(18);
    const notice = (): string => query('.installments [role=status]').textContent.trim();
    expect(notice()).toBe('');

    await fill({ 'card-number': '378282246310005' });
    expect(installmentCounts()).toHaveLength(12);
    expect(installments().value).toBe('12');
    expect(notice()).toBe('Acima de 12x, só Visa e Mastercard. Trocamos 18x por 12x.');

    await fill({ 'card-number': visa });
    expect(installmentCounts()).toHaveLength(21);
    expect(installments().value).toBe('12');
    expect(notice()).not.toBe('');

    await chooseInstallments(21);
    expect(notice()).toBe('');
    await pay();
    const request = http.expectOne('/api/orders');
    expect(bodyOf(request)['payment']).toMatchObject({ installments: 21 });
    request.flush({ ...orderJson, method: 'credit_card', pix: null });
    await settle();
  });

  it('total menor: a parcela que não cabe mais vira a maior possível, com aviso', async () => {
    await open();
    await chooseCard();
    await chooseInstallments(18);
    TestBed.inject(MochilaStore).put('sofa-soneca', cents(3000));
    await settle();
    expect(installments().value).toBe('6');
    expect(query('.installments [role=status]').textContent).toContain(
      'O total mudou e não cabe mais em 18x. Trocamos por 6x.',
    );
  });

  it('segura a saída da página só enquanto o envio está no ar', async () => {
    const leave = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    expect(leave()).toBe(false);
    await pay();
    expect(leave()).toBe(true);
    await loseAnswer();
    expect(leave()).toBe(false);
  });

  it('se a tela do pedido não abre, avisa que o pedido existe', async () => {
    vi.spyOn(TestBed.inject(Router), 'navigate').mockRejectedValue(new Error('chunk'));
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    await pay();
    http.expectOne('/api/orders').flush(orderJson);
    await settle();
    expect(problems().textContent).toContain('Não pague de novo');
    expect(root.textContent).toContain('Voltar ao pedido');
  });

  it('pagador recusado no Pix fala dos dados, não de cartão', async () => {
    await open();
    await fill({ nickname: 'Tia', ...PAYER });
    await pay();
    await fail(http.expectOne('/api/orders'), 'payment-declined', 402);
    expect(problems().textContent).toContain('O banco não aceitou os dados');
    expect(problems().textContent).toContain('Nada foi cobrado');
    expect(problems().textContent).not.toMatch(/cartão|Trocar para Pix/);
  });

  describe('com um pedido guardado', () => {
    const ORDER_URL = `/api/orders/${ORDER_ID}`;

    beforeEach(() => {
      TestBed.inject(ActiveOrderStore).track(ORDER_ID);
    });

    it('pago com a aba fechada: esvazia a Mochila e explica', async () => {
      await open();
      http.expectOne(ORDER_URL).flush({ ...orderJson, status: 'paid', pix: null });
      await settle();
      expect(query('[data-testid=paid-notice]').textContent).toContain('Seu pagamento caiu!');
      expect(query('[data-testid=paid-notice] a').getAttribute('href')).toBe(`/pedido/${ORDER_ID}`);
      expect(TestBed.inject(MochilaStore).isEmpty()).toBe(true);
      expect(root.querySelector('[data-testid=pay]')).toBeNull();
    });

    it('ainda pendente: pede para não pagar de novo e confere ao voltar para a aba', async () => {
      await open();
      http.expectOne(ORDER_URL).flush(orderJson);
      await settle();
      expect(query('.waiting').textContent).toContain('não pague de novo');
      expect(TestBed.inject(MochilaStore).count()).toBe(1);

      document.dispatchEvent(new Event('visibilitychange'));
      http.expectOne(ORDER_URL).flush({ ...orderJson, status: 'paid', pix: null });
      await settle();
      expect(root.querySelector('[data-testid=paid-notice]')).not.toBeNull();
    });
  });

  it('cartão recusado: limpa o cartão, troca a chave e oferece Pix', async () => {
    await open();
    await chooseCard();
    await fill({ nickname: 'Tia', ...PAYER, ...CARD });
    await chooseInstallments(3);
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
