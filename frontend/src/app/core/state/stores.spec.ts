import { TestBed } from '@angular/core/testing';

import { catalogJson } from '../../testing/fixtures';
import { ApiClient } from '../api/api-client';
import { ApiError } from '../api/api-error';
import { type Catalog, catalogDecoder } from '../api/models';
import { AudioPreference } from '../audio/audio-preference';
import { cents } from '../money/money';
import { CatalogStore } from './catalog.store';
import { MOCHILA_STORAGE_KEY, MochilaStore } from './mochila.store';
import { OrderDraftStore } from './order-draft.store';

const getCatalog = vi.fn<() => Promise<Catalog>>();

beforeEach(() => {
  localStorage.clear();
  getCatalog.mockReset().mockResolvedValue(catalogDecoder(catalogJson, ''));
  TestBed.configureTestingModule({
    providers: [{ provide: ApiClient, useValue: { getCatalog } }],
  });
});

describe('CatalogStore', () => {
  it('carrega uma vez, mesmo com chamadas simultâneas', async () => {
    const store = TestBed.inject(CatalogStore);
    expect(store.status()).toBe('idle');
    const loads = [store.load(), store.load()];
    expect(store.status()).toBe('loading');
    await Promise.all(loads);
    await store.load();
    expect(getCatalog).toHaveBeenCalledTimes(1);
    expect(store.status()).toBe('ready');
    expect(store.sections().map((section) => section.category.id)).toEqual(['sala', 'cozinha']);
    expect(store.upsells().map((item) => item.id)).toEqual(['kit-ifood']);
    expect(store.sandbox()).toBe(true);
  });

  it('guarda o erro e deixa tentar de novo', async () => {
    getCatalog.mockRejectedValueOnce(new ApiError('network', 'Caiu.'));
    const store = TestBed.inject(CatalogStore);
    await store.load();
    expect(store.status()).toBe('error');
    expect(store.error()?.kind).toBe('network');
    await store.load();
    expect(store.status()).toBe('ready');
    expect(store.error()).toBeNull();
  });
});

describe('MochilaStore', () => {
  it('soma, troca o valor do mesmo item, remove e esvazia', () => {
    const store = TestBed.inject(MochilaStore);
    expect(store.put('sofa-soneca', cents(1000))).toBe('added');
    expect(store.put('kit-ifood', cents(500))).toBe('added');
    expect(store.put('sofa-soneca', cents(2000))).toBe('updated');
    expect(store.count()).toBe(2);
    expect(store.total()).toBe(2500);
    expect(store.amountOf('sofa-soneca')).toBe(2000);
    expect(store.toOrderLines()).toEqual([
      { item_id: 'sofa-soneca', amount: 2000 },
      { item_id: 'kit-ifood', amount: 500 },
    ]);
    store.remove('sofa-soneca');
    expect(store.amountOf('sofa-soneca')).toBeNull();
    store.clear();
    expect(store.isEmpty()).toBe(true);
  });

  it('respeita o máximo de linhas e o total do catálogo', async () => {
    await TestBed.inject(CatalogStore).load();
    const store = TestBed.inject(MochilaStore);
    expect(store.put('sofa-soneca', cents(5_000_001))).toBe('over-limit');
    expect(store.isEmpty()).toBe(true);
    for (let index = 0; index < 20; index++) {
      store.put(`item-${index}`, cents(1));
    }
    expect(store.put('mais-um', cents(1))).toBe('full');
    expect(store.put('item-3', cents(2))).toBe('updated');
  });

  it('cruza com o catálogo e tira itens desconhecidos', async () => {
    const store = TestBed.inject(MochilaStore);
    store.put('sofa-soneca', cents(480_000));
    store.put('item-antigo', cents(100));
    expect(store.dropUnknownItems()).toBe(0);
    await TestBed.inject(CatalogStore).load();
    expect(store.entries()).toMatchObject([
      { itemId: 'sofa-soneca', percent: 150, overkill: true },
    ]);
    expect(store.dropUnknownItems()).toBe(1);
    expect(store.count()).toBe(1);
  });

  it('persiste só id e valor, e recupera depois', () => {
    TestBed.inject(MochilaStore).put('sofa-soneca', cents(1234));
    TestBed.inject(OrderDraftStore).message.set('segredo');
    expect(JSON.parse(localStorage.getItem(MOCHILA_STORAGE_KEY) ?? '')).toEqual({
      version: '1',
      lines: [{ item_id: 'sofa-soneca', amount_cents: 1234 }],
    });
    expect(localStorage).toHaveLength(1);

    TestBed.resetTestingModule();
    const restored = TestBed.inject(MochilaStore);
    expect(restored.restored()).toBe(false);
    restored.restore();
    expect(restored.restored()).toBe(true);
    expect(restored.amountOf('sofa-soneca')).toBe(1234);
  });

  it.each([
    'não é json',
    '[]',
    '{"version":"2","lines":[]}',
    '{"version":"1","lines":[{"item_id":"sofa","amount_cents":-5}]}',
    '{"version":"1","lines":[{"item_id":"sofa","amount_cents":1.5}]}',
    '{"version":"1","lines":[{"item_id":"<img>","amount_cents":5}]}',
    '{"version":"1","lines":[{"item_id":"a","amount_cents":999999999},{"item_id":"b","amount_cents":1}]}',
  ])('começa vazia com conteúdo salvo inválido: %s', (text) => {
    localStorage.setItem(MOCHILA_STORAGE_KEY, text);
    const store = TestBed.inject(MochilaStore);
    store.restore();
    expect(store.lines()).toEqual([]);
  });

  it('acompanha mudanças de outra aba', () => {
    const store = TestBed.inject(MochilaStore);
    store.restore();
    localStorage.setItem(
      MOCHILA_STORAGE_KEY,
      '{"version":"1","lines":[{"item_id":"kit-ifood","amount_cents":700}]}',
    );
    window.dispatchEvent(new StorageEvent('storage', { key: MOCHILA_STORAGE_KEY }));
    expect(store.total()).toBe(700);
  });
});

describe('OrderDraftStore', () => {
  it('sem recado não soma nem envia nada dele', async () => {
    await TestBed.inject(CatalogStore).load();
    TestBed.inject(MochilaStore).put('kit-ifood', cents(4000));
    const draft = TestBed.inject(OrderDraftStore);
    draft.selectedTier.set('legendary');
    draft.nickname.set('Tia');
    draft.message.set('Viva!');
    expect(draft.total()).toBe(4000);
    expect(draft.toPublicFields()).toEqual({
      immortal_tier: 'none',
      message: null,
      nickname: null,
      lines: [{ item_id: 'kit-ifood', amount: 4000 }],
    });
  });

  it.each([
    ['common', 4100],
    ['gold', 9000],
    ['legendary', 14_000],
  ] as const)('soma o recado %s ao total', async (tier, total) => {
    await TestBed.inject(CatalogStore).load();
    TestBed.inject(MochilaStore).put('kit-ifood', cents(4000));
    const draft = TestBed.inject(OrderDraftStore);
    draft.wantsMessage.set(true);
    draft.selectedTier.set(tier);
    draft.message.set(' Viva! ');
    expect(draft.total()).toBe(total);
    expect(draft.toPublicFields()).toMatchObject({ immortal_tier: tier, message: 'Viva!' });
  });

  it('o apelido é opcional', () => {
    const draft = TestBed.inject(OrderDraftStore);
    draft.wantsMessage.set(true);
    draft.message.set('Viva!');
    draft.nickname.set('   ');
    expect(draft.toPublicFields().nickname).toBeNull();
    draft.nickname.set('  Tia  ');
    expect(draft.toPublicFields().nickname).toBe('Tia');
  });

  it('depois do pedido pago, apaga só o recado que foi com ele', () => {
    const draft = TestBed.inject(OrderDraftStore);
    draft.wantsMessage.set(true);
    draft.selectedTier.set('gold');
    draft.nickname.set('Tia');
    draft.message.set(' Viva! ');
    const sent = draft.messageFields();
    for (const other of [
      { immortal_tier: 'common' },
      { message: 'Outro' },
      { nickname: null },
    ] as const) {
      draft.clearSent({ ...sent, ...other });
      expect(draft.messageFields()).toEqual(sent);
    }
    draft.clearSent(sent);
    expect(draft.wantsMessage()).toBe(false);
    expect(draft.selectedTier()).toBe('common');
    expect([draft.message(), draft.nickname()]).toEqual(['', '']);
  });
});

describe('AudioPreference', () => {
  it('começa com som e lembra as duas escolhas', () => {
    const audio = TestBed.inject(AudioPreference);
    audio.restore();
    expect([audio.muted(), audio.musicMuted()]).toEqual([false, false]);
    audio.toggleMusic();
    TestBed.resetTestingModule();
    const next = TestBed.inject(AudioPreference);
    next.restore();
    expect([next.muted(), next.musicMuted()]).toEqual([false, true]);
    next.toggleMute();
    next.toggleMusic();
    TestBed.resetTestingModule();
    const last = TestBed.inject(AudioPreference);
    last.restore();
    expect([last.muted(), last.musicMuted()]).toEqual([true, false]);
  });
});
