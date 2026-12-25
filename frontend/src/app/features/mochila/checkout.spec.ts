import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { ApiError, type ApiErrorKind } from '../../core/api/api-error';
import { AudioService } from '../../core/audio/audio-service';
import { provideAudio } from '../../core/audio/provide-audio';
import { PRIVACY_VERSION } from '../../core/legal/legal';
import { cents } from '../../core/money/money';
import { ActiveOrderStore } from '../../core/state/active-order.store';
import { MochilaStore } from '../../core/state/mochila.store';
import { type PaymentAttempt, PaymentAttemptStore } from '../../core/state/payment-attempt.store';
import { Snackbar } from '../../shared';
import {
  catalogJson,
  ORDER_ID,
  orderJson,
  problemJson,
  WITHOUT_MESSAGE,
} from '../../testing/fixtures';
import { jokesIn } from '../../testing/serious-text';
import { checkoutForm, type CheckoutModel, EMPTY_CARD } from './checkout-form';
import { Mochila } from './mochila';
import { ORDER_PAGE_FAILED, toFailure } from './payment-failure';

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

  const text = (selector: string): string =>
    query(selector).textContent.replace(/\s+/g, ' ').trim();
  const total = (): string => text('[data-testid=total]');
  const problems = (): HTMLElement => query('[data-testid=problems]');
  const paymentSection = (): HTMLElement => query('[data-testid=payment-section]');
  const orderProblem = (slug: string, status: number, extra: object = {}): void => {
    http.expectOne('/api/orders').flush(problemJson(slug, status, extra), {
      status,
      statusText: 'Erro',
    });
  };
  const acceptTermsBox = (): HTMLInputElement =>
    queryAs('[data-testid=accept-terms]', HTMLInputElement);

  async function fill(values: Readonly<Record<string, string>>): Promise<void> {
    for (const [testId, value] of Object.entries(values)) {
      const input = control(testId);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await settle();
  }

  async function acceptTerms(): Promise<void> {
    const box = acceptTermsBox();
    if (!box.checked) {
      box.click();
      await settle();
    }
  }

  async function chooseWantsMessage(wants: boolean): Promise<void> {
    query(`input[name=wants-message][value=${wants ? 'yes' : 'no'}]`).click();
    await settle();
  }

  async function chooseTier(tier: 'common' | 'gold' | 'legendary'): Promise<void> {
    query(`input[name=immortal-tier][value=${tier}]`).click();
    await settle();
  }

  async function pay(): Promise<void> {
    query('#checkout').dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  }

  async function chooseMethod(method: 'pix' | 'credit_card'): Promise<void> {
    query(`input[name=method][value=${method}]`).click();
    await settle();
  }
  const chooseCard = (): Promise<void> => chooseMethod('credit_card');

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
  const installmentCount = (): number => installments().options.length;

  async function chooseInstallments(count: number): Promise<void> {
    installments().value = String(count);
    installments().dispatchEvent(new Event('change'));
    await settle();
  }

  async function open(amount = 32_000, extraItem = false): Promise<void> {
    const mochila = TestBed.inject(MochilaStore);
    mochila.restore();
    mochila.put('sofa-soneca', cents(amount));
    if (extraItem) {
      mochila.put('kit-ifood', cents(4000));
    }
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

  it('sem recado: nada dele é pedido nem enviado, e a Mochila fica até o pagamento', async () => {
    await open();
    expect(query('input[name=wants-message][value=no]')).toHaveProperty('checked', true);
    expect(text('[data-testid=wants-message]')).toContain('+ R$ 0,00');
    expect(root.querySelector('[data-testid=message-fields]')).toBeNull();
    expect(total()).toBe('R$ 320,00');

    await fill(PAYER);
    expect(control('cpf').value).toBe('529.982.247-25');
    await acceptTerms();
    await pay();

    const request = http.expectOne('/api/orders');
    expect(bodyOf(request)).toEqual({
      nickname: null,
      message: null,
      immortal_tier: 'none',
      privacy_version: PRIVACY_VERSION,
      expected_total: '320.00',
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

  it('os três níveis entram no total, e cada escolha toca um som só', async () => {
    await open();
    const play = vi.spyOn(TestBed.inject(AudioService), 'play');
    const steps: readonly (readonly [() => Promise<void>, string, string])[] = [
      [() => chooseWantsMessage(true), 'message-common', 'R$ 321,00'],
      [() => chooseTier('gold'), 'message-immortal', 'R$ 370,00'],
      [() => chooseTier('legendary'), 'message-immortal', 'R$ 420,00'],
      [() => chooseTier('common'), 'message-common', 'R$ 321,00'],
      [() => chooseWantsMessage(false), 'back', 'R$ 320,00'],
    ];
    for (const [choose, sound, expected] of steps) {
      play.mockClear();
      await choose();
      expect(play.mock.calls).toEqual([[sound]]);
      expect(total()).toBe(expected);
    }
  });

  it('com Sim, só o recado é obrigatório: sem apelido vai null e a tela avisa do Anônimo', async () => {
    await open();
    await chooseWantsMessage(true);
    expect(text('[data-testid=nickname]')).toContain('Em branco, o recado sai como Anônimo');
    expect(text('[data-testid=nickname]')).toContain('nunca aparece no mural');
    await fill({ nickname: '   ', ...PAYER });
    await acceptTerms();
    await pay();
    expect(problems().querySelectorAll('li')).toHaveLength(1);
    expect(problems().textContent).toContain('Escreva o seu recado');

    await fill({ message: ' Felicidades ao casal! ' });
    await pay();
    const request = http.expectOne('/api/orders');
    expect(bodyOf(request)).toMatchObject({
      immortal_tier: 'common',
      nickname: null,
      message: 'Felicidades ao casal!',
    });
    request.flush(orderJson);
    await settle();
  });

  it('quem desiste do recado não envia o que digitou, e tudo volta se mudar de ideia', async () => {
    await open();
    await chooseWantsMessage(true);
    await chooseTier('legendary');
    await fill({ nickname: 'Tia', message: 'Oi', ...PAYER });
    await chooseWantsMessage(false);
    expect(root.querySelector('[data-testid=message-fields]')).toBeNull();
    await acceptTerms();
    await pay();
    const request = http.expectOne('/api/orders');
    expect(bodyOf(request)).toMatchObject({ immortal_tier: 'none', nickname: null, message: null });
    await fail(request, 'payment-unavailable', 503, { not_charged: true });

    await chooseWantsMessage(true);
    expect(control('nickname').value).toBe('Tia');
    expect(control('message').value).toBe('Oi');
    expect(control('message').getAttribute('aria-invalid')).not.toBe('true');
    expect(total()).toBe('R$ 420,00');
  });

  it('o recado fica fora do formulário: Enter no apelido não paga', async () => {
    await open();
    await chooseWantsMessage(true);
    expect(control('nickname').form).toBeNull();
    expect(control('message').form).toBeNull();
    expect(control('cpf').form).toBe(query('#checkout'));
  });

  it('presentes, oferta, recado e resumo vêm antes do pagamento', async () => {
    await open();
    for (const selector of [
      '[data-testid=upsell]',
      '[data-testid=wants-message]',
      'app-bag-summary',
    ]) {
      const order = query(selector).compareDocumentPosition(paymentSection());
      expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    query('app-bag-summary button').click();
    expect(document.activeElement).toBe(query('#payment-title'));
  });

  it('área de pagamento: aviso de segurança, uso dos dados e documentos em outra aba', async () => {
    await open();
    expect(text('[data-testid=secure-note]')).toBe(
      'Ambiente seguro com criptografia TLS • Processado via Asaas • Os dados do cartão não são armazenados neste site',
    );
    const section = text('[data-testid=payment-section]');
    expect(section).toContain('Os itens são convertidos em dinheiro para John e Laila.');
    expect(section).toContain('processar o pagamento no Asaas, enviar o recibo');
    expect(section).toContain('Nunca aparecem no mural público.');

    expect(acceptTermsBox().checked).toBe(false);
    for (const path of ['/termos', '/privacidade']) {
      const link = queryAs(`#checkout a[href="${path}"]`, HTMLAnchorElement);
      expect(link.target).toBe('_blank');
      expect(link.rel).toContain('noopener');
      expect(link.textContent).toContain('(abre em outra aba)');
    }
  });

  it('campos de pagamento: preenchimento automático, teclado certo e dica lida com o campo', async () => {
    await open();
    await chooseCard();
    const expected: Readonly<Record<string, readonly [string, string]>> = {
      'full-name': ['name', 'text'],
      cpf: ['off', 'numeric'],
      email: ['email', 'email'],
      'card-number': ['cc-number', 'numeric'],
      'card-holder': ['cc-name', 'text'],
      'card-expiry': ['cc-exp', 'numeric'],
      'card-cvv': ['cc-csc', 'numeric'],
      'postal-code': ['billing postal-code', 'numeric'],
      phone: ['tel-national', 'tel'],
    };
    for (const [testId, [autocomplete, inputMode]] of Object.entries(expected)) {
      expect(control(testId).getAttribute('autocomplete')).toBe(autocomplete);
      expect(control(testId).getAttribute('inputmode')).toBe(inputMode);
    }
    const expiry = control('card-expiry');
    const hint = query(`#${expiry.getAttribute('aria-describedby') ?? ''}`);
    expect(hint.textContent).toBe('Formato: MM/AA');
    expect(hint.compareDocumentPosition(expiry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('digitar e escolher na área de pagamento não faz som nenhum', async () => {
    await open();
    const audio = TestBed.inject(AudioService);
    const play = vi.spyOn(audio, 'play');
    const coin = vi.spyOn(audio, 'playCoin');
    await chooseCard();
    await fill({ ...PAYER, ...CARD });
    await chooseInstallments(6);
    await acceptTerms();
    expect(play).not.toHaveBeenCalled();
    expect(coin).not.toHaveBeenCalled();
  });

  it('o aceite é obrigatório; documento desatualizado pede para ler de novo e desmarca', async () => {
    await open();
    await fill(PAYER);
    await pay();
    expect(problems().textContent).toContain('aceite os Termos de Uso e a Política de Privacidade');
    expect(acceptTermsBox().getAttribute('aria-invalid')).toBe('true');
    expect(text('#accept-terms-erro')).toContain('Para continuar, aceite');

    await acceptTerms();
    expect(acceptTermsBox().getAttribute('aria-invalid')).toBe('false');
    await pay();
    const first = http.expectOne('/api/orders');
    expect(bodyOf(first)['privacy_version']).toBe(PRIVACY_VERSION);
    await fail(first, 'privacy-outdated', 422, { not_charged: true });
    expect(problems().textContent).toContain('Recarregue para ler e aceitar a versão atual');
    expect(problems().textContent).toContain('Este envio não foi cobrado');
    expect(problems().textContent).not.toContain('Revise os campos');
    expect(query('[data-testid=reload]').textContent).toContain('Recarregar a página');
    expect(TestBed.inject(PaymentAttemptStore).unresolved()).toBe(false);
    expect(acceptTermsBox().checked).toBe(false);

    await pay();
    http.expectNone('/api/orders');
    await acceptTerms();
    await pay();
    const second = http.expectOne('/api/orders');
    expect(keyOf(second)).not.toBe(keyOf(first));
    second.flush(orderJson);
    await settle();
  });

  it('manda o total que o botão mostra; se o preço mudou no servidor, pede para recarregar', async () => {
    await open();
    await chooseWantsMessage(true);
    await chooseTier('gold');
    await fill({ message: 'Viva!', ...PAYER });
    await acceptTerms();
    expect(total()).toBe('R$ 370,00');
    await pay();
    const request = http.expectOne('/api/orders');
    expect(bodyOf(request)['expected_total']).toBe('370.00');
    await fail(request, 'total-changed', 422, { not_charged: true });
    expect(problems().textContent).toContain('O valor do pedido foi atualizado');
    expect(problems().textContent).toContain('Este envio não foi cobrado');
    expect(query('[data-testid=reload]').textContent).toContain('Recarregar a página');
    expect(TestBed.inject(PaymentAttemptStore).unresolved()).toBe(false);
  });

  it('clique duplo manda um pedido só', async () => {
    await open();
    await fill(PAYER);
    await acceptTerms();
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
    // Nome, CPF, e-mail e aceite: sem recado, o recado não entra.
    expect(problems().querySelectorAll('li')).toHaveLength(4);
    expect(jokesIn(problems().textContent)).toEqual([]);
    expect(control('cpf').getAttribute('aria-invalid')).toBe('true');
    problems().querySelector<HTMLButtonElement>('li button')?.click();
    expect(document.activeElement).toBe(control('full-name'));

    await chooseCard();
    expect(root.querySelector('[data-testid=problems]')).toBeNull();
    expect(control('card-number').getAttribute('aria-invalid')).toBe('false');
  });

  it('a bandeira aparece dentro do campo enquanto se digita', async () => {
    await open();
    await chooseCard();
    const badge = (): HTMLElement => query('[data-testid=card-brand]');
    expect(badge().getAttribute('role')).toBe('status');
    expect(badge().textContent).toBe('');

    for (const [number, brand, name] of [
      ['4111 11', 'visa', 'Visa'],
      ['4011 78', 'elo', 'Elo'],
      ['5067 01', 'elo', 'Elo'],
      ['5555 55', 'mastercard', 'Mastercard'],
      ['2221 00', 'mastercard', 'Mastercard'],
      ['3782 82', 'amex', 'Amex'],
      ['6062 82', 'hipercard', 'Hipercard'],
      ['3056 93', 'diners', 'Diners'],
      ['6011 00', 'discover', 'Discover'],
      ['3528 00', 'jcb', 'JCB'],
    ] as const) {
      await fill({ 'card-number': number });
      expect(badge().dataset['brand']).toBe(brand);
      expect(badge().textContent).toBe(`Bandeira identificada: ${name}`);
    }
    await fill({ 'card-number': '' });
    expect(badge().textContent).toBe('');
  });

  it('Amex: máscara 4-6-5 e código de 4 dígitos, com dica e erro próprios', async () => {
    await open();
    await chooseCard();
    await fill({ ...PAYER, ...CARD, 'card-number': '378282246310005', 'card-cvv': '123' });
    expect(control('card-number').value).toBe('3782 822463 10005');
    expect(text('[data-testid=card-cvv]')).toContain('4 dígitos, na frente');
    await acceptTerms();
    await pay();
    expect(problems().textContent).toContain('São 4 dígitos.');

    await fill({ 'card-cvv': '12345' });
    expect(control('card-cvv').value).toBe('1234');
    await pay();
    const request = http.expectOne('/api/orders');
    expect(bodyOf(request)['payment']).toMatchObject({
      card: { number: '378282246310005', cvv: '1234' },
    });
    request.flush({ ...orderJson, method: 'credit_card', pix: null });
    await settle();
  });

  it('parcelas seguem a bandeira em silêncio: 21x, Elo cai para 12x e apagar libera 21x', async () => {
    await open();
    await chooseCard();
    const methods = (): string => text('.methods');
    const quiet = (): void => {
      expect(jokesIn(paymentSection().textContent)).toEqual([]);
      expect(installments().querySelector('optgroup')).toBeNull();
    };
    expect(installmentCount()).toBe(21);
    expect(methods()).toContain('Em até 21x sem juros');
    quiet();
    await chooseInstallments(21);
    expect(text('.plan')).toBe('Cartão de crédito, 21x de R$ 15,23 sem juros');

    await fill({ 'card-number': '5067 01' });
    expect(installmentCount()).toBe(12);
    expect(installments().value).toBe('12');
    expect(methods()).toContain('Em até 12x sem juros');
    expect(text('.plan')).toBe('Cartão de crédito, 12x de R$ 26,66 sem juros');
    quiet();

    await fill({ 'card-number': '' });
    expect(installmentCount()).toBe(21);
    expect(methods()).toContain('Em até 21x sem juros');
    // Ninguém volta sozinho para mais parcelas do que estava vendo.
    expect(installments().value).toBe('12');
    quiet();

    for (const [number, most] of [
      [CARD['card-number'], 21],
      ['5555 5555 5555 4444', 21],
      ['3782 822463 10005', 12],
      // Completo e válido, mas de bandeira que não conhecemos: o servidor também recusa mais de 12x.
      ['9999 9999 9999 9995', 12],
    ] as const) {
      await fill({ 'card-number': number });
      expect(installmentCount()).toBe(most);
      quiet();
    }

    await fill({ ...PAYER, ...CARD });
    await acceptTerms();
    await chooseInstallments(21);
    await pay();
    const request = http.expectOne('/api/orders');
    expect(bodyOf(request)['payment']).toMatchObject({ installments: 21 });
    request.flush({ ...orderJson, method: 'credit_card', pix: null });
    await settle();
  });

  it('total menor: a parcela que não cabe mais vira a maior possível, sem aviso', async () => {
    await open();
    await chooseCard();
    await chooseInstallments(18);
    TestBed.inject(MochilaStore).put('sofa-soneca', cents(3000));
    await settle();
    expect(installmentCount()).toBe(6);
    expect(installments().value).toBe('6');
    expect(text('.methods')).toContain('Em até 6x sem juros');
    expect(jokesIn(paymentSection().textContent)).toEqual([]);
  });

  it('avisa quando a divisão não é exata', async () => {
    await open();
    await chooseCard();
    expect(text('#parcelas-dica')).toBe('');
    await chooseInstallments(3);
    expect(text('#parcelas-dica')).toContain('entra em uma das parcelas');
    await chooseInstallments(2);
    expect(text('#parcelas-dica')).toBe('');
  });

  it('sem resposta, a chave vale até para conteúdo novo; só a escolha explícita troca', async () => {
    await open();
    await fill(PAYER);
    await acceptTerms();
    await pay();
    const first = await loseAnswer();
    expect(problems().textContent).toContain('não cobra duas vezes');
    expect(document.activeElement).toBe(problems());

    await pay();
    const second = http.expectOne('/api/orders');
    expect(keyOf(second)).toBe(keyOf(first));
    expect(bodyOf(second)).toEqual(bodyOf(first));
    await fail(second, 'payment-unavailable', 503);

    await fill({ 'full-name': 'Maria Alterada' });
    await pay();
    const third = http.expectOne('/api/orders');
    expect(keyOf(third)).toBe(keyOf(first));
    await fail(third, 'idempotency-conflict', 409);
    expect(problems().textContent).toContain('pode ter sido cobrada');
    expect(problems().textContent).toContain('Confira o aplicativo do seu banco');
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
    await fill(PAYER);
    await acceptTerms();
    await pay();
    const first = await loseAnswer();
    await fill({ 'full-name': 'Maria Alterada' });
    await pay();
    await fail(http.expectOne('/api/orders'), 'idempotency-conflict', 409);
    await fill({ 'full-name': PAYER['full-name'] });
    await pay();
    const recovered = http.expectOne('/api/orders');
    expect(keyOf(recovered)).toBe(keyOf(first));
    expect(bodyOf(recovered)).toEqual(bodyOf(first));
    recovered.flush(orderJson);
    await settle();
  });

  it('escolher pagar de novo com campo inválido não abre mão da chave', async () => {
    await open();
    await fill(PAYER);
    await acceptTerms();
    await pay();
    const first = await loseAnswer();
    await fill({ 'full-name': 'Maria Alterada' });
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
    await chooseWantsMessage(true);
    await fill({ nickname: 'Tia', message: 'Oi', ...PAYER });
    await acceptTerms();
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
    expect(query('[data-testid=unresolved]').textContent).toContain('pode ter sido cobrada');
    expect(jokesIn(query('[data-testid=unresolved]').textContent)).toEqual([]);
    await chooseWantsMessage(true);
    await fill({ nickname: 'Tia', message: 'Oi', ...PAYER });
    await acceptTerms();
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
    await fill({ ...PAYER, ...CARD });
    await acceptTerms();
    await pay();
    const first = await loseAnswer();

    await chooseMethod('pix');
    expect(query('[data-testid=unresolved]').textContent).toContain('pode ter sido cobrada');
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

  it('recusa de campo no meio não faz esquecer a tentativa sem resposta', async () => {
    await open();
    await chooseWantsMessage(true);
    await fill({ nickname: 'Tia', message: 'Oi', ...PAYER });
    await acceptTerms();
    await pay();
    const first = await loseAnswer();

    await fill({ message: 'veja exemplo.com' });
    await pay();
    await fail(http.expectOne('/api/orders'), 'message-rejected', 422);
    expect(TestBed.inject(PaymentAttemptStore).unresolved()).toBe(true);
    await fill({ message: 'Oi' });
    await pay();
    const last = http.expectOne('/api/orders');
    expect(keyOf(last)).toBe(keyOf(first));
    expect(bodyOf(last)).toEqual(bodyOf(first));
    last.flush(orderJson);
    await settle();
  });

  it('cartão fora do ar sem cobrar: o Pix segue direto, com chave nova', async () => {
    await open();
    await chooseCard();
    await fill({ ...PAYER, ...CARD });
    await acceptTerms();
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
    await fill({ ...PAYER, ...CARD });
    await acceptTerms();
    await pay();
    const paused = http.expectOne('/api/orders');
    await fail(paused, 'rate-limited', 429, { not_charged: true });
    expect(problems().textContent).toContain('Muitas tentativas em pouco tempo');
    expect(problems().textContent).toContain('Trocar para Pix');
    expect(problems().textContent).not.toContain('não cobra duas vezes');
    await fill({ 'full-name': 'Maria Silva' });
    await pay();
    const next = http.expectOne('/api/orders');
    expect(keyOf(next)).not.toBe(keyOf(paused));
    next.flush(orderJson);
    await settle();
  });

  it('not_charged também resolve a dúvida de um envio anterior com a mesma chave', async () => {
    await open();
    await fill(PAYER);
    await acceptTerms();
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
    await fill(PAYER);
    await acceptTerms();
    await pay();
    const first = http.expectOne('/api/orders');
    await fail(first, slug, status);
    expect(problems().textContent).toContain('não cobra duas vezes');
    expect(problems().textContent).not.toContain('Nada foi cobrado');
    await fill({ 'full-name': 'Maria Silva' });
    await pay();
    const second = http.expectOne('/api/orders');
    expect(keyOf(second)).toBe(keyOf(first));
    second.flush(orderJson);
    await settle();
  });

  it('muitas tentativas: diz quanto esperar', async () => {
    await open();
    await fill(PAYER);
    await acceptTerms();
    await pay();
    http.expectOne('/api/orders').flush(problemJson('rate-limited', 429), {
      status: 429,
      statusText: 'Erro',
      headers: { 'Retry-After': '90' },
    });
    await settle();
    expect(problems().textContent).toContain('Aguarde 2 minutos antes de tentar novamente.');
  });

  it.each([
    ['rate-limited', 429],
    ['payment-unavailable', 503],
    ['payment-declined', 402],
    ['idempotency-conflict', 409],
    ['validation', 422],
    ['unknown-item', 422],
    ['privacy-outdated', 422],
    ['total-changed', 422],
    ['above-limit', 422],
    ['internal', 500],
  ])('%s: texto próprio e sério, nunca o do servidor', async (slug, status) => {
    await open();
    await chooseCard();
    await fill({ ...PAYER, ...CARD });
    await acceptTerms();
    await pay();
    orderProblem(slug, status, {
      detail: 'Calma, treinador! O caixa da lojinha fugiu.',
      ...(slug === 'validation' && {
        errors: [{ field: 'payment', message: 'Zoeira do servidor.' }],
      }),
      ...(slug === 'privacy-outdated' && { not_charged: true }),
    });
    await settle();
    expect(problems().textContent).toMatch(/cobrad[ao]/);
    expect(jokesIn(paymentSection().textContent)).toEqual([]);
  });

  it('segura a saída da página só enquanto o envio está no ar', async () => {
    const leave = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await open();
    await fill(PAYER);
    await acceptTerms();
    expect(leave()).toBe(false);
    await pay();
    expect(leave()).toBe(true);
    expect(paymentSection().textContent).toContain('Processando. Não feche esta página.');
    await loseAnswer();
    expect(leave()).toBe(false);

    // Pedido aceito: se a tela dele precisar abrir por inteiro, ninguém pergunta se quer sair.
    let opened: (done: boolean) => void = () => undefined;
    vi.mocked(TestBed.inject(Router).navigate).mockReturnValue(
      new Promise((resolve) => {
        opened = resolve;
      }),
    );
    await pay();
    http.expectOne('/api/orders').flush(orderJson);
    await settle();
    expect(leave()).toBe(false);
    opened(true);
    await settle();
  });

  it('se a tela do pedido não abre, avisa que o pedido existe', async () => {
    vi.spyOn(TestBed.inject(Router), 'navigate').mockRejectedValue(new Error('chunk'));
    await open();
    await fill(PAYER);
    await acceptTerms();
    await pay();
    http.expectOne('/api/orders').flush(orderJson);
    await settle();
    expect(problems().textContent).toContain('Não pague novamente');
    expect(root.textContent).toContain('Voltar ao pedido');
  });

  it('pagador recusado no Pix fala dos dados, não de cartão', async () => {
    await open();
    await fill(PAYER);
    await acceptTerms();
    await pay();
    await fail(http.expectOne('/api/orders'), 'payment-declined', 402);
    expect(problems().textContent).toContain('Não foi possível gerar o Pix');
    expect(problems().textContent).toContain('Confira o nome completo, o CPF e o e-mail');
    expect(problems().textContent).toContain('Nada foi cobrado');
    expect(problems().textContent).not.toMatch(/cartão|Trocar para Pix/);
  });

  describe('com um pedido guardado', () => {
    const ORDER_URL = `/api/orders/${ORDER_ID}`;

    beforeEach(() => {
      TestBed.inject(ActiveOrderStore).track(ORDER_ID, WITHOUT_MESSAGE);
    });

    it('pago com a aba fechada: esvazia a Mochila e explica', async () => {
      await open();
      http.expectOne(ORDER_URL).flush({ ...orderJson, status: 'paid', pix: null });
      await settle();
      expect(query('[data-testid=paid-notice]').textContent).toContain('Pagamento confirmado!');
      expect(query('[data-testid=paid-notice] a').getAttribute('href')).toBe(`/pedido/${ORDER_ID}`);
      expect(TestBed.inject(MochilaStore).isEmpty()).toBe(true);
      expect(root.querySelector('[data-testid=pay]')).toBeNull();
    });

    it('ainda pendente: pede para não pagar de novo e confere ao voltar para a aba', async () => {
      await open();
      http.expectOne(ORDER_URL).flush(orderJson);
      await settle();
      expect(query('.waiting').textContent).toContain('não realize um novo pagamento');
      expect(TestBed.inject(MochilaStore).count()).toBe(1);

      document.dispatchEvent(new Event('visibilitychange'));
      http.expectOne(ORDER_URL).flush({ ...orderJson, status: 'paid', pix: null });
      await settle();
      expect(root.querySelector('[data-testid=paid-notice]')).not.toBeNull();
    });

    it('pago com outro presente na Mochila: o próximo pedido começa sem o recado', async () => {
      const sent = { immortal_tier: 'common', message: 'Oi', nickname: 'Tia' } as const;
      TestBed.inject(ActiveOrderStore).track(ORDER_ID, sent);
      await open(32_000, true);
      http.expectOne(ORDER_URL).flush(orderJson);
      await settle();
      await chooseWantsMessage(true);
      await fill({ nickname: 'Tia', message: 'Oi' });

      document.dispatchEvent(new Event('visibilitychange'));
      http.expectOne(ORDER_URL).flush({ ...orderJson, status: 'paid', pix: null });
      await settle();
      expect(TestBed.inject(MochilaStore).count()).toBe(1);
      expect(query('input[name=wants-message][value=no]')).toHaveProperty('checked', true);
      await chooseWantsMessage(true);
      expect(control('nickname').value).toBe('');
      expect(control('message').value).toBe('');
    });
  });

  it('cartão recusado: limpa o cartão, troca a chave e oferece Pix', async () => {
    await open();
    await chooseCard();
    await fill({ ...PAYER, ...CARD });
    await acceptTerms();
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
    expect(problems().textContent).toContain('Pagamento não autorizado');
    // O cartão foi apagado por segurança: isso não é campo esquecido.
    expect(problems().textContent).not.toContain('Revise os campos');
    expect(control('card-number').getAttribute('aria-invalid')).toBe('false');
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
    // O botão sumiu com o aviso: o foco segue para a forma de pagamento que passou a valer.
    expect(document.activeElement).toBe(query('input[name=method][value=pix]'));
  });

  it('erro do servidor aparece no campo certo e some ao editar', async () => {
    await open();
    await chooseWantsMessage(true);
    await fill({ nickname: 'Tia', message: 'veja exemplo.com', ...PAYER });
    await acceptTerms();
    await pay();
    orderProblem('message-rejected', 422, {
      errors: [{ field: 'message', message: 'Links não são permitidos no mural.' }],
    });
    await settle();
    expect(query('[data-testid=message]').textContent).toContain('Links não são permitidos');
    // Na área de pagamento, o aviso é o da casa.
    expect(problems().textContent).toContain('O recado para o mural não foi aceito.');
    expect(problems().textContent).not.toContain('Links');
    await fill({ message: 'Felicidades!' });
    expect(query('[data-testid=message]').textContent).not.toContain('Links não são permitidos');
    await pay();
    http.expectOne('/api/orders').flush(orderJson);
    await settle();
  });

  it('erro do servidor em campo do cartão não trava o Pix', async () => {
    await open();
    await chooseCard();
    await fill({ ...PAYER, ...CARD });
    await acceptTerms();
    await pay();
    await fail(http.expectOne('/api/orders'), 'validation', 422, {
      errors: [{ field: 'payment.card.number', message: 'Número de cartão inválido.' }],
    });
    expect(text('[data-testid=card-number]')).toContain('Número de cartão inválido.');
    await chooseMethod('pix');
    await pay();
    const pix = http.expectOne('/api/orders');
    expect(bodyOf(pix)['payment']).toEqual({ method: 'pix' });
    pix.flush(orderJson);
    await settle();
  });

  it('erro sem campo na tela vira aviso geral, sem travar o reenvio', async () => {
    await open();
    await fill(PAYER);
    await acceptTerms();
    await pay();
    orderProblem('installments-invalid', 422, {
      errors: [{ field: 'payment.installments', message: 'Acima de 12x, só com Visa.' }],
    });
    await settle();
    expect(problems().textContent).toContain('Selecione um número menor e tente novamente.');
    expect(jokesIn(problems().textContent)).toEqual([]);
    await pay();
    http.expectOne('/api/orders').flush(orderJson);
    await settle();
  });

  it('abaixo do piso explica quanto falta e não envia', async () => {
    await open(300);
    await fill(PAYER);
    await acceptTerms();
    expect(text('.problem')).toBe('O valor mínimo para pagamento é R$ 5,00. Faltam R$ 2,00.');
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
    expect(document.activeElement?.textContent).toBe('Presentes escolhidos');
  });

  it('tirar o último presente e desfazer nunca deixam o foco perdido', async () => {
    await open();
    const remove = query('[data-testid=bag-line] button[pmIconButton]');
    remove.focus();
    remove.click();
    await settle();
    expect(document.activeElement).toBe(query('#mochila-title'));
    const notice = TestBed.inject(Snackbar).message();
    expect(notice?.text).toBe('Sofá da Soneca Lendária saiu da Mochila.');

    notice?.action?.run();
    await settle();
    expect(document.activeElement?.textContent).toBe('Presentes escolhidos');
    expect(TestBed.inject(MochilaStore).total()).toBe(32_000);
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

  it('todas as validações de formato de checkout-form têm tom sério', () => {
    const model = signal<CheckoutModel>({
      nickname: 'x'.repeat(50),
      message: 'x'.repeat(300),
      full_name: 'x'.repeat(120),
      cpf: '11111111111',
      email: 'invalido',
      accept_terms: false,
      method: 'credit_card',
      card: {
        ...EMPTY_CARD,
        holder_name: 'x'.repeat(120),
        number: '4000000000000001',
        expiry: '13/99',
        cvv: '12',
        postal_code: '123',
        address_number: 'x'.repeat(20),
        phone: '111',
      },
    });
    const form = TestBed.runInInjectionContext(() =>
      checkoutForm(model, {
        nicknameMax: signal(40),
        messageMax: signal(240),
        wantsMessage: signal(true),
        totalProblem: signal('O valor total está abaixo do mínimo.'),
      }),
    );
    const messages = [
      ...form()
        .errorSummary()
        .map((error) => error.message ?? ''),
      ...((): string[] => {
        model.update((current) => ({ ...current, card: { ...current.card, expiry: '01/20' } }));
        return form.card
          .expiry()
          .errors()
          .map((error) => error.message ?? '');
      })(),
    ];
    expect(messages).toContain('CPF inválido. Confira os 11 dígitos.');
    expect(messages).toContain('E-mail inválido. Use o formato nome@exemplo.com.');
    expect(messages).toContain('Número do cartão inválido. Confira os dígitos.');
    expect(messages).toContain('Validade inválida. Informe mês e ano, como 05/30.');
    expect(messages).toContain('Este cartão está vencido.');
    expect(messages).toContain('Código de segurança inválido. São 3 dígitos.');
    expect(messages).toContain('CEP inválido. São 8 dígitos.');
    expect(messages).toContain('Telefone inválido. Informe DDD e número, como (11) 99999-9999.');
    expect(messages.some((message) => message.startsWith('Use no máximo '))).toBe(true);
    for (const message of messages) {
      expect(jokesIn(message), message).toEqual([]);
    }
  });

  it('todos os slugs e ramos de payment-failure têm tom sério', () => {
    const kinds: readonly ApiErrorKind[] = [
      'validation',
      'unknown-item',
      'message-rejected',
      'immortal-needs-message',
      'privacy-outdated',
      'total-changed',
      'below-floor',
      'above-limit',
      'installments-invalid',
      'idempotency-key-missing',
      'idempotency-conflict',
      'order-pending',
      'payment-declined',
      'payment-unavailable',
      'rate-limited',
      'payload-too-large',
      'not-found',
      'method-not-allowed',
      'unauthorized',
      'forbidden',
      'internal',
      'network',
      'contract',
      'unknown',
    ];
    const attempt: PaymentAttempt = { key: 'k', fresh: true, fingerprint: 'f' };
    const texts: string[] = [ORDER_PAGE_FAILED.title, ...ORDER_PAGE_FAILED.messages];
    for (const kind of kinds) {
      for (const method of ['pix', 'credit_card'] as const) {
        for (const notCharged of [false, true]) {
          for (const retryAfterSeconds of [null, 1, 45, 60, 120]) {
            const failure = toFailure(
              new ApiError(kind, 'Texto de zoeira do servidor', { notCharged, retryAfterSeconds }),
              attempt,
              method,
            );
            texts.push(failure.title, ...failure.messages);
          }
        }
      }
    }
    for (const text of texts) {
      expect(text.trim().length).toBeGreaterThan(0);
      expect(jokesIn(text), text).toEqual([]);
    }
  });
});
