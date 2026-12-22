import { TestBed } from '@angular/core/testing';

import { ORDER_ID, orderJson } from '../../testing/fixtures';
import { ApiClient } from '../api/api-client';
import { ApiError } from '../api/api-error';
import { type OrderRequest, type OrderView, orderViewDecoder } from '../api/models';
import { cents } from '../money/money';
import { ACTIVE_ORDER_STORAGE_KEY, ActiveOrderStore } from './active-order.store';
import { MochilaStore } from './mochila.store';
import { OrderDraftStore } from './order-draft.store';
import { PaymentAttemptStore } from './payment-attempt.store';

const lines = [{ item_id: 'sofa-soneca', name: 'Sofá', amount: cents(32_000), overkill: false }];
const request: OrderRequest = {
  nickname: 'Tia',
  message: null,
  immortal_tier: 'none',
  lines: [{ item_id: 'sofa-soneca', amount: cents(32_000) }],
  payer: { full_name: 'Fulana', cpf: '1', email: 'fulana@example.com' },
  payment: { method: 'pix' },
};

function settled(status: OrderView['status']): Pick<OrderView, 'id' | 'status' | 'lines'> {
  return { id: ORDER_ID, status, lines };
}

describe('ActiveOrderStore', () => {
  let mochila: MochilaStore;

  function open(): ActiveOrderStore {
    mochila = TestBed.inject(MochilaStore);
    mochila.restore();
    return TestBed.inject(ActiveOrderStore);
  }

  beforeEach(() => {
    localStorage.clear();
  });

  it('sobrevive ao recarregar e guarda só o id', () => {
    open().track(ORDER_ID);
    TestBed.resetTestingModule();
    expect(open().id()).toBe(ORDER_ID);
    expect(localStorage.getItem(ACTIVE_ORDER_STORAGE_KEY)).toBe(
      JSON.stringify({ version: '1', order_id: ORDER_ID }),
    );
  });

  it('pago: tira da Mochila só o que o pedido levou, uma vez só', () => {
    const store = open();
    mochila.put('sofa-soneca', cents(32_000));
    mochila.put('kit-ifood', cents(4000));
    TestBed.inject(OrderDraftStore).message.set('Oi');
    store.track(ORDER_ID);

    expect(store.settle(settled('paid'))).toBe(true);
    expect(mochila.lines().map((line) => line.itemId)).toEqual(['kit-ifood']);
    expect(TestBed.inject(OrderDraftStore).message()).toBe('');

    mochila.put('sofa-soneca', cents(32_000));
    expect(store.settle(settled('paid'))).toBe(false);
    expect(mochila.count()).toBe(2);
  });

  it('valor trocado depois do pedido fica na Mochila', () => {
    const store = open();
    store.track(ORDER_ID);
    mochila.put('sofa-soneca', cents(50_000));
    store.settle(settled('paid'));
    expect(mochila.count()).toBe(1);
  });

  it.each(['declined', 'expired', 'refunded'] as const)('%s: Mochila e recado ficam', (status) => {
    const store = open();
    const draft = TestBed.inject(OrderDraftStore);
    mochila.put('sofa-soneca', cents(32_000));
    draft.message.set('Oi');
    store.track(ORDER_ID);
    expect(store.settle(settled(status))).toBe(true);
    expect([mochila.count(), draft.message(), store.id()]).toEqual([1, 'Oi', null]);
  });

  it('pendente ou de outro navegador não mexe em nada', () => {
    const store = open();
    expect(store.settle(settled('paid'))).toBe(false);
    store.track(ORDER_ID);
    expect(store.settle(settled('pending'))).toBe(false);
    expect(store.id()).toBe(ORDER_ID);
  });

  it('ao encerrar um pedido, uma tentativa sem resposta continua em aberto', () => {
    const store = open();
    const attempts = TestBed.inject(PaymentAttemptStore);
    store.track(ORDER_ID);
    const lost = attempts.begin(request);
    attempts.unanswered(lost);
    store.settle(settled('paid'));
    expect(attempts.begin(request).key).toBe(lost.key);
  });

  describe('check', () => {
    const getOrder = vi.fn<(id: string) => Promise<OrderView>>();

    beforeEach(() => {
      getOrder.mockReset();
      TestBed.configureTestingModule({
        providers: [{ provide: ApiClient, useValue: { getOrder } }],
      });
    });

    it('sem pedido guardado não consulta', async () => {
      await expect(open().check()).resolves.toBeNull();
      expect(getOrder).not.toHaveBeenCalled();
    });

    it('pago com a aba fechada: encerra e devolve o pedido', async () => {
      const store = open();
      const paid = orderViewDecoder({ ...orderJson, status: 'paid', pix: null }, '');
      getOrder.mockResolvedValue(paid);
      mochila.put('sofa-soneca', cents(32_000));
      store.track(ORDER_ID);
      await expect(store.check()).resolves.toEqual(paid);
      expect([store.id(), mochila.count()]).toEqual([null, 0]);
    });

    it('pendente ou sem rede: continua guardado; inexistente: esquece', async () => {
      const store = open();
      store.track(ORDER_ID);
      getOrder.mockResolvedValueOnce(orderViewDecoder(orderJson, ''));
      await store.check();
      getOrder.mockRejectedValueOnce(new ApiError('network', 'Caiu.'));
      await store.check();
      expect(store.id()).toBe(ORDER_ID);
      getOrder.mockRejectedValueOnce(new ApiError('not-found', 'Não achei.', { status: 404 }));
      await store.check();
      expect(store.id()).toBeNull();
    });
  });

  it('ignora conteúdo adulterado', () => {
    localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, '{"version":"1","order_id":"../admin"}');
    expect(open().id()).toBeNull();
  });
});
