import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';

import { toApiMoney } from '../money/money';
import { toApiError } from './api-error';
import { type Decoder, object, oneOf } from './decode';
import {
  type AdminMuralEntry,
  adminMuralDecoder,
  adminMuralEntryDecoder,
  type AdminMuralPage,
  type AdminOrder,
  adminOrderDecoder,
  adminOrdersDecoder,
  type AdminOrdersPage,
  type AdminSummary,
  adminSummaryDecoder,
  type Catalog,
  catalogDecoder,
  type MuralPage,
  muralPageDecoder,
  type OrderRequest,
  type OrderView,
  orderViewDecoder,
} from './models';

export interface PageQuery {
  readonly before?: string | null;
  readonly limit?: number;
}

const READ_TIMEOUT_MS = 15_000;
/** Maior que os 95 s do nginx e os 85 s do backend: desistir antes deixaria o resultado ambíguo. */
const ORDER_TIMEOUT_MS = 100_000;
const healthDecoder = object({ status: oneOf(['ok']) });

/** Um método por rota de docs/API_CONTRACT.md. Toda promessa rejeita só com `ApiError`. */
@Service()
export class ApiClient {
  private readonly http = inject(HttpClient);

  async isHealthy(): Promise<boolean> {
    return this.probe('/api/health');
  }

  async isReady(): Promise<boolean> {
    return this.probe('/api/ready');
  }

  getCatalog(): Promise<Catalog> {
    return this.get('/api/catalog', catalogDecoder);
  }

  /** Reuse a mesma chave ao repetir o mesmo corpo: é ela que impede a cobrança em dobro. */
  createOrder(order: OrderRequest, idempotencyKey: string): Promise<OrderView> {
    const body = {
      ...order,
      expected_total: toApiMoney(order.expected_total),
      lines: order.lines.map(({ item_id, amount }) => ({ item_id, amount: toApiMoney(amount) })),
    };
    return send(
      this.http.post<unknown>('/api/orders', body, {
        headers: new HttpHeaders({ 'Idempotency-Key': idempotencyKey }),
        timeout: ORDER_TIMEOUT_MS,
      }),
      orderViewDecoder,
    );
  }

  getOrder(id: string): Promise<OrderView> {
    return this.get(`/api/orders/${encodeURIComponent(id)}`, orderViewDecoder);
  }

  getMural(query: PageQuery = {}): Promise<MuralPage> {
    return this.get('/api/mural', muralPageDecoder, query);
  }

  getAdminSummary(): Promise<AdminSummary> {
    return this.get('/api/admin/summary', adminSummaryDecoder);
  }

  getAdminOrders(query: PageQuery = {}): Promise<AdminOrdersPage> {
    return this.get('/api/admin/orders', adminOrdersDecoder, query);
  }

  getAdminMural(query: PageQuery = {}): Promise<AdminMuralPage> {
    return this.get('/api/admin/mural', adminMuralDecoder, query);
  }

  setMuralHidden(id: string, hidden: boolean): Promise<AdminMuralEntry> {
    return send(
      this.http.patch<unknown>(
        `/api/admin/mural/${encodeURIComponent(id)}`,
        { hidden },
        { timeout: READ_TIMEOUT_MS },
      ),
      adminMuralEntryDecoder,
    );
  }

  /** Apaga de vez os dados pessoais do pedido (LGPD, art. 18). Não tem volta. */
  anonymizeOrder(id: string): Promise<AdminOrder> {
    return send(
      this.http.delete<unknown>(`/api/admin/orders/${encodeURIComponent(id)}/personal-data`, {
        timeout: READ_TIMEOUT_MS,
      }),
      adminOrderDecoder,
    );
  }

  /** Só existe com o gateway mock (`catalog.payment.sandbox`); fora dele responde `not-found`. */
  async simulatePayment(orderId: string): Promise<void> {
    await send(
      this.http.post<unknown>(`/api/dev/orders/${encodeURIComponent(orderId)}/confirm`, null, {
        timeout: READ_TIMEOUT_MS,
      }),
      () => null,
    );
  }

  private get<T>(url: string, decoder: Decoder<T>, query: PageQuery = {}): Promise<T> {
    let params = new HttpParams();
    if (query.before) {
      params = params.set('before', query.before);
    }
    if (query.limit !== undefined) {
      params = params.set('limit', query.limit);
    }
    return send(this.http.get<unknown>(url, { params, timeout: READ_TIMEOUT_MS }), decoder);
  }

  private async probe(url: string): Promise<boolean> {
    return this.get(url, healthDecoder).then(
      () => true,
      () => false,
    );
  }
}

async function send<T>(request: Observable<unknown>, decoder: Decoder<T>): Promise<T> {
  try {
    return decoder(await firstValueFrom(request), '');
  } catch (error) {
    throw toApiError(error);
  }
}
