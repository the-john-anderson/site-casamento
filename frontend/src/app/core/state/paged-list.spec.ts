import { ApiError } from '../api/api-error';
import { type Page, PagedList } from './paged-list';

type Item = Readonly<{ id: string; text?: string }>;

function deferred<T>(): PromiseWithResolvers<T> {
  return Promise.withResolvers<T>();
}

describe('PagedList', () => {
  it('pagina pelo cursor e ignora itens repetidos', async () => {
    const fetchPage = vi
      .fn<(before: string | null) => Promise<Page<Item>>>()
      .mockResolvedValueOnce({ items: [{ id: 'c' }, { id: 'b' }], next: 'b' })
      .mockResolvedValueOnce({ items: [{ id: 'b' }, { id: 'a' }], next: null });
    const list = new PagedList<Item>(fetchPage);
    expect(list.loaded()).toBe(false);
    expect(await list.refresh()).toBe(true);
    expect(list.hasMore()).toBe(true);
    expect(await list.loadMore()).toBe(1);
    expect(fetchPage.mock.calls).toEqual([[null], ['b']]);
    expect(list.items().map(({ id }) => id)).toEqual(['c', 'b', 'a']);
    expect(list.hasMore()).toBe(false);
    expect(await list.loadMore()).toBe(0);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('descarta a página atrasada quando a lista foi recarregada', async () => {
    const slow = deferred<Page<Item>>();
    const fetchPage = vi
      .fn<(before: string | null) => Promise<Page<Item>>>()
      .mockResolvedValueOnce({ items: [{ id: 'b' }], next: 'b' })
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce({ items: [{ id: 'c' }], next: null });
    const list = new PagedList<Item>(fetchPage);
    await list.refresh();
    const more = list.loadMore();
    expect(list.loadingMore()).toBe(true);
    await list.refresh();
    slow.resolve({ items: [{ id: 'a' }], next: null });
    expect(await more).toBe(0);
    expect(list.items()).toEqual([{ id: 'c' }]);
    expect(list.version()).toBe(2);
  });

  it('mantém os itens no erro e repete a operação que falhou', async () => {
    const fetchPage = vi
      .fn<(before: string | null) => Promise<Page<Item>>>()
      .mockResolvedValueOnce({ items: [{ id: 'b' }], next: 'b' })
      .mockRejectedValueOnce(new ApiError('internal', 'Caiu.'))
      .mockResolvedValueOnce({ items: [{ id: 'a' }], next: null });
    const list = new PagedList<Item>(fetchPage);
    await list.refresh();
    expect(await list.loadMore()).toBe(0);
    expect(list.error()?.message).toBe('Caiu.');
    expect(list.items()).toHaveLength(1);
    await list.retry();
    expect(fetchPage).toHaveBeenLastCalledWith('b');
    expect(list.error()).toBeNull();
    expect(list.items()).toHaveLength(2);
  });

  it('troca só o item pedido', async () => {
    const list = new PagedList<Item>(() =>
      Promise.resolve({ items: [{ id: 'a' }, { id: 'b' }], next: null }),
    );
    await list.refresh();
    list.update('b', (item) => ({ ...item, text: 'novo' }));
    expect(list.items()).toEqual([{ id: 'a' }, { id: 'b', text: 'novo' }]);
  });
});
