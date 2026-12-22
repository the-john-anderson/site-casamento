import { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { FakeEventSource } from '../../testing/fake-event-source';
import { ORDER_ID, orderJson } from '../../testing/fixtures';
import { ApiClient } from './api-client';
import { ApiError } from './api-error';
import { type OrderStatus, type OrderView, orderViewDecoder } from './models';
import {
  EVENT_SOURCE_FACTORY,
  type EventSourceFactory,
  FIRST_EVENT_TIMEOUT_MS,
  type OrderWatch,
  OrderWatcher,
  POLL_INTERVAL_MS,
} from './order-watcher';

function order(status: OrderStatus): OrderView {
  return orderViewDecoder({ ...orderJson, status }, '');
}

describe('OrderWatcher', () => {
  const getOrder = vi.fn<(id: string) => Promise<OrderView>>();
  let sources: FakeEventSource[];

  function start(factory?: EventSourceFactory): OrderWatch {
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: { getOrder } },
        {
          provide: EVENT_SOURCE_FACTORY,
          useValue:
            factory ??
            ((url: string) => {
              const source = new FakeEventSource(url);
              sources.push(source);
              return source;
            }),
        },
      ],
    });
    return TestBed.inject(OrderWatcher).watch(ORDER_ID, TestBed.inject(DestroyRef));
  }

  function source(): FakeEventSource {
    const [first] = sources;
    if (!first) {
      throw new Error('O stream não foi aberto.');
    }
    return first;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    sources = [];
    getOrder.mockReset().mockResolvedValue(order('pending'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('busca o pedido, abre o SSE e vira paid quando o evento chega', async () => {
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.order()?.status).toBe('pending');
    expect(source().url).toBe(`/api/orders/${ORDER_ID}/events`);

    source().emitStatus('pending');
    expect(watch.mode()).toBe('live');
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5);
    expect(getOrder).toHaveBeenCalledTimes(1);

    getOrder.mockResolvedValue(order('paid'));
    source().emitStatus('paid');
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.order()?.status).toBe('paid');
    expect(watch.mode()).toBe('closed');
    expect(source().readyState).toBe(FakeEventSource.CLOSED);
  });

  it('Pix sem código: consulta junto com o SSE e para quando o código chega', async () => {
    getOrder.mockResolvedValue({ ...order('pending'), pix: null });
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    source().emitStatus('pending');
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(watch.mode()).toBe('live');
    expect(getOrder).toHaveBeenCalledTimes(3);

    getOrder.mockResolvedValue(order('pending'));
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(watch.order()?.pix?.copy_paste).toBe('000201');
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5);
    expect(getOrder).toHaveBeenCalledTimes(4);
    expect(source().readyState).not.toBe(FakeEventSource.CLOSED);
  });

  it('Pix sem código: consulta com o SSE no ar mesmo se a primeira consulta falhou', async () => {
    getOrder
      .mockRejectedValueOnce(new ApiError('network', 'Caiu.'))
      .mockResolvedValue({ ...order('pending'), pix: null });
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    source().emitStatus('pending');
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.order()?.pix).toBeNull();
    expect(getOrder).toHaveBeenCalledTimes(2);

    getOrder.mockResolvedValue(order('pending'));
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(watch.mode()).toBe('live');
    expect(watch.order()?.pix?.copy_paste).toBe('000201');
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5);
    expect(getOrder).toHaveBeenCalledTimes(3);
  });

  it('com o SSE no ar, insiste até conhecer o pedido e então para', async () => {
    getOrder.mockRejectedValue(new ApiError('network', 'Caiu.'));
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    source().emitStatus('pending');
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(watch.order()).toBeNull();
    expect(getOrder).toHaveBeenCalledTimes(3);

    getOrder.mockResolvedValue(order('pending'));
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5);
    expect(watch.order()?.status).toBe('pending');
    expect(watch.mode()).toBe('live');
    expect(getOrder).toHaveBeenCalledTimes(4);
  });

  it('cartão pendente não tem código para esperar', async () => {
    getOrder.mockResolvedValue({ ...order('pending'), method: 'credit_card', pix: null });
    start();
    await vi.advanceTimersByTimeAsync(0);
    source().emitStatus('pending');
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5);
    expect(getOrder).toHaveBeenCalledTimes(1);
  });

  it('cai para polling a cada 3 s quando o SSE falha, e para no estado final', async () => {
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    source().fail();
    expect(watch.mode()).toBe('polling');
    expect(source().readyState).toBe(FakeEventSource.CLOSED);

    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(getOrder).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(getOrder).toHaveBeenCalledTimes(2);

    getOrder.mockResolvedValue(order('paid'));
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(watch.order()?.status).toBe('paid');
    expect(watch.mode()).toBe('closed');
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(getOrder).toHaveBeenCalledTimes(3);
  });

  it('cai para polling se o stream abre mas fica mudo', async () => {
    const watch = start();
    await vi.advanceTimersByTimeAsync(FIRST_EVENT_TIMEOUT_MS - 1);
    expect(watch.mode()).toBe('connecting');
    await vi.advanceTimersByTimeAsync(1);
    expect(watch.mode()).toBe('polling');
  });

  it('faz polling quando não existe EventSource', async () => {
    const watch = start(() => null);
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.mode()).toBe('polling');
  });

  it('mantém o acompanhamento em erro passageiro e respeita Retry-After', async () => {
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    source().fail();
    getOrder.mockRejectedValueOnce(
      new ApiError('rate-limited', 'Devagar.', { status: 429, retryAfterSeconds: 10 }),
    );
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(watch.error()?.kind).toBe('rate-limited');
    expect(watch.mode()).toBe('polling');

    await vi.advanceTimersByTimeAsync(9999);
    expect(getOrder).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(getOrder).toHaveBeenCalledTimes(3);
    expect(watch.error()).toBeNull();
  });

  it('para de vez quando o pedido não é deste convidado', async () => {
    getOrder.mockRejectedValue(new ApiError('not-found', 'Não achei.', { status: 404 }));
    const watch = start();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(watch.mode()).toBe('closed');
    expect(watch.error()?.kind).toBe('not-found');
    expect(sources).toHaveLength(0);
    expect(getOrder).toHaveBeenCalledTimes(1);
  });

  it('segue por polling se a consulta falhar logo depois do evento final', async () => {
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    getOrder.mockRejectedValueOnce(new ApiError('network', 'Caiu.'));
    source().emitStatus('paid');
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.mode()).toBe('polling');
    getOrder.mockResolvedValue(order('paid'));
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(watch.order()?.status).toBe('paid');
  });

  it('ignora evento malformado e consulta ao voltar para a aba', async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    source().emitRaw('{');
    source().emitRaw('{"status":"hackeado"}');
    await vi.advanceTimersByTimeAsync(0);
    expect(getOrder).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(getOrder).toHaveBeenCalledTimes(2);
  });

  it('fecha tudo quando o dono é destruído', async () => {
    const watch = start();
    await vi.advanceTimersByTimeAsync(0);
    TestBed.resetTestingModule();
    expect(watch.mode()).toBe('closed');
    expect(source().readyState).toBe(FakeEventSource.CLOSED);
    await vi.advanceTimersByTimeAsync(FIRST_EVENT_TIMEOUT_MS + POLL_INTERVAL_MS);
    expect(getOrder).toHaveBeenCalledTimes(1);
  });
});
