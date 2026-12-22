import { TestBed } from '@angular/core/testing';

import { ORDER_ID } from '../../testing/fixtures';
import { type OrderView } from '../api/models';
import { cents } from '../money/money';
import { ACTIVE_ORDER_STORAGE_KEY, ActiveOrderStore } from './active-order.store';
import { MochilaStore } from './mochila.store';
import { OrderDraftStore } from './order-draft.store';

const lines = [{ item_id: 'sofa-soneca', name: 'Sofá', amount: cents(32_000), overkill: false }];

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

  it('ignora conteúdo adulterado', () => {
    localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, '{"version":"1","order_id":"../admin"}');
    expect(open().id()).toBeNull();
  });
});
