import { readFileSync } from 'node:fs';

import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import {
  catalogJson,
  MURAL_ID,
  muralEntryJson,
  ORDER_ID,
  orderJson,
  problemJson,
} from '../../testing/fixtures';
import { cents } from '../money/money';
import { ApiClient } from './api-client';
import { ApiError } from './api-error';
import { catalogDecoder, type OrderRequest } from './models';

const orderRequest: OrderRequest = {
  immortal_tier: 'none',
  message: null,
  nickname: null,
  privacy_version: '2026-12-24',
  expected_total: cents(32_000),
  lines: [{ item_id: 'sofa-soneca', amount: cents(32_000) }],
  payer: { full_name: 'Fulana de Tal', cpf: '00000000000', email: 'fulana@example.com' },
  payment: { method: 'pix' },
};

async function captureError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) {
      return error;
    }
    throw error;
  }
  throw new Error('A promessa deveria ter rejeitado.');
}

describe('ApiClient', () => {
  let api: ApiClient;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(ApiClient);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('valida o catálogo e converte dinheiro para centavos', async () => {
    const promise = api.getCatalog();
    http.expectOne('/api/catalog').flush({ ...catalogJson, campo_novo: 1 });
    const catalog = await promise;
    expect(catalog.items[0]?.price).toBe(320_000);
    expect(catalog.payment.min_charge).toBe(500);
    expect(catalog).not.toHaveProperty('campo_novo');
  });

  it('aceita o catálogo versionado do backend', () => {
    const file: unknown = JSON.parse(readFileSync('../backend/data/catalog.json', 'utf8'));
    const { limits, payment } = catalogJson;
    const catalog = catalogDecoder({ ...Object(file), limits, payment }, '');
    expect(catalog.items.length).toBeGreaterThanOrEqual(12);
  });

  it.each([
    ['dinheiro como número', { ...orderJson, total: 370 }],
    ['status desconhecido', { ...orderJson, status: 'maybe' }],
    ['campo ausente', { ...orderJson, lines: undefined }],
    ['data inválida', { ...orderJson, created_at: 'ontem' }],
    ['corpo que não é objeto', 'oi'],
  ])('rejeita resposta fora do contrato: %s', async (_name, body) => {
    const error = captureError(api.getOrder(ORDER_ID));
    http.expectOne(`/api/orders/${ORDER_ID}`).flush(body);
    expect((await error).kind).toBe('contract');
  });

  it('cria o pedido com Idempotency-Key e valores em string decimal', async () => {
    const promise = api.createOrder(orderRequest, 'chave-1');
    const pending = http.expectOne({ method: 'POST', url: '/api/orders' });
    expect(pending.request.headers.get('Idempotency-Key')).toBe('chave-1');
    expect(pending.request.body).toEqual({
      ...orderRequest,
      expected_total: '320.00',
      lines: [{ item_id: 'sofa-soneca', amount: '320.00' }],
    });
    pending.flush(orderJson, { status: 201, statusText: 'Created' });
    expect((await promise).pix?.copy_paste).toBe('000201');
  });

  it('mapeia problem+json, com erros por campo', async () => {
    const error = captureError(api.createOrder(orderRequest, 'chave-1'));
    http.expectOne('/api/orders').flush(
      problemJson('validation', 422, {
        errors: [{ field: 'payer.cpf', message: 'CPF inválido.' }],
      }),
      { status: 422, statusText: 'Unprocessable', headers: { 'X-Request-ID': 'req-9' } },
    );
    const result = await error;
    expect(result.kind).toBe('validation');
    expect(result.status).toBe(422);
    expect(result.message).toBe('Detalhe de validation.');
    expect(result.requestId).toBe('req-9');
    expect(result.fieldMessage('payer.cpf')).toBe('CPF inválido.');
    expect(result.fieldMessage('payer.email')).toBeNull();
  });

  it('lê Retry-After no 429', async () => {
    const error = captureError(api.getMural());
    http.expectOne('/api/mural').flush(problemJson('rate-limited', 429), {
      status: 429,
      statusText: 'Too Many Requests',
      headers: { 'Retry-After': '30' },
    });
    expect(await error).toMatchObject({ kind: 'rate-limited', retryAfterSeconds: 30 });
  });

  it.each([
    ['true', { not_charged: true }, true],
    ['false', { not_charged: false }, false],
    ['ausente', {}, false],
    ['texto', { not_charged: 'true' }, false],
    ['número', { not_charged: 1 }, false],
    ['true fora de um problem+json', { not_charged: true, type: undefined }, false],
  ])('not_charged %s', async (_name, extra, expected) => {
    const error = captureError(api.createOrder(orderRequest, 'chave-1'));
    http
      .expectOne('/api/orders')
      .flush(problemJson('payment-unavailable', 503, extra), { status: 503, statusText: 'Erro' });
    expect((await error).notCharged).toBe(expected);
  });

  it('usa mensagem própria quando o erro não é problem+json', async () => {
    const error = captureError(api.getCatalog());
    http.expectOne('/api/catalog').flush('<html>502</html>', {
      status: 502,
      statusText: 'Bad Gateway',
    });
    const result = await error;
    expect(result.kind).toBe('unknown');
    expect(result.message).not.toContain('html');
  });

  it('trata queda de rede como network', async () => {
    const error = captureError(api.getCatalog());
    http.expectOne('/api/catalog').error(new ProgressEvent('error'));
    expect((await error).kind).toBe('network');
  });

  it('pagina o mural', async () => {
    const promise = api.getMural({ before: MURAL_ID, limit: 10 });
    http
      .expectOne(`/api/mural?before=${MURAL_ID}&limit=10`)
      .flush({ hall_of_fame: [], entries: [muralEntryJson], next_before: null });
    expect((await promise).entries[0]?.nickname).toBe('Tia do Pavê');
  });

  it('cobre as rotas do admin', async () => {
    const summary = api.getAdminSummary();
    http.expectOne('/api/admin/summary').flush({
      paid_total: '10.00',
      gifts_total: '10.00',
      immortal_total: '0.00',
      paid_orders: 1,
      pending_orders: 0,
      refunded_orders: 0,
      items: [{ item_id: 'kit-ifood', name: 'Kit', total: '10.00', contributions: 1 }],
    });
    expect((await summary).paid_total).toBe(1000);

    const orders = api.getAdminOrders({ limit: 5 });
    http.expectOne('/api/admin/orders?limit=5').flush({
      orders: [
        {
          id: ORDER_ID,
          status: 'paid',
          nickname: 'Tia',
          payer_name: 'Fulana',
          payer_email: 'fulana@example.com',
          message: null,
          immortal_tier: 'none',
          total: '10.00',
          method: 'pix',
          installments: 1,
          lines: [{ item_id: 'kit-ifood', name: 'Kit', amount: '10.00', percent: '25.00' }],
          created_at: '2027-01-01T00:00:00Z',
          paid_at: '2027-01-01T00:01:00Z',
          privacy_version: null,
          privacy_accepted_at: null,
          anonymized_at: null,
        },
      ],
      next_before: null,
    });
    expect((await orders).orders[0]?.lines[0]?.percent).toBe('25.00');

    const adminEntry = { ...muralEntryJson, hidden: false, order_id: ORDER_ID };
    const mural = api.getAdminMural();
    http.expectOne('/api/admin/mural').flush({ entries: [adminEntry], next_before: null });
    expect((await mural).entries[0]?.hidden).toBe(false);

    const patch = api.setMuralHidden(MURAL_ID, true);
    const request = http.expectOne({ method: 'PATCH', url: `/api/admin/mural/${MURAL_ID}` });
    expect(request.request.body).toEqual({ hidden: true });
    request.flush({ ...adminEntry, hidden: true });
    expect((await patch).hidden).toBe(true);
  });

  it('simula o pagamento e consulta a saúde', async () => {
    const confirm = api.simulatePayment(ORDER_ID);
    http
      .expectOne({ method: 'POST', url: `/api/dev/orders/${ORDER_ID}/confirm` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await expect(confirm).resolves.toBeUndefined();

    const health = api.isHealthy();
    http.expectOne('/api/health').flush({ status: 'ok' });
    await expect(health).resolves.toBe(true);

    const ready = api.isReady();
    http
      .expectOne('/api/ready')
      .flush(problemJson('internal', 503), { status: 503, statusText: 'Unavailable' });
    await expect(ready).resolves.toBe(false);
  });
});
