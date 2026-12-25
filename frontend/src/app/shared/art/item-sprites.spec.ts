import { readFileSync } from 'node:fs';

import { ITEM_SPRITES, itemSprite } from './item-sprites';
import { ITEM_PALETTE } from './items/palette';
import { toLayers } from './pixel-art';

interface CatalogFile {
  readonly items: readonly { readonly sprite: string }[];
}

const catalog = JSON.parse(readFileSync('../backend/data/catalog.json', 'utf8')) as CatalogFile;
const catalogSprites = catalog.items.map(({ sprite }) => sprite);

const EMPTY_ROW = '.'.repeat(32);

describe('desenhos dos produtos', () => {
  it('todo produto do catálogo tem desenho, e não sobra desenho sem produto', () => {
    expect(Object.keys(ITEM_SPRITES).sort()).toEqual([...new Set(catalogSprites)].sort());
  });

  it.each(Object.entries(ITEM_SPRITES))('%s: 32x32 com 1 px de respiro em volta', (_, rows) => {
    expect(rows).toHaveLength(32);
    expect(rows.filter((row) => row.length !== 32)).toEqual([]);
    expect([rows.at(0), rows.at(-1)]).toEqual([EMPTY_ROW, EMPTY_ROW]);
    expect(rows.filter((row) => !row.startsWith('.') || !row.endsWith('.'))).toEqual([]);
  });

  it('todos usam só cores da paleta mestra, e a paleta não tem cor sem uso', () => {
    const used = new Set(Object.values(ITEM_SPRITES).flat().join('').replaceAll('.', ''));
    expect([...used].sort()).toEqual(Object.keys(ITEM_PALETTE).sort());
    expect(Object.values(ITEM_PALETTE).filter((color) => !/^#[\da-f]{6}$/.test(color))).toEqual([]);
    expect(new Set(Object.values(ITEM_PALETTE)).size).toBe(used.size);
  });

  it('itemSprite entrega um traço por cor e reaproveita a conta', () => {
    const layers = itemSprite('sofa-soneca');
    expect(layers).toEqual(toLayers(ITEM_SPRITES['sofa-soneca'] ?? [], ITEM_PALETTE));
    expect(new Set(layers?.map(({ color }) => color)).size).toBe(layers?.length);
    expect(itemSprite('sofa-soneca')).toBe(layers);
  });

  it.each(['produto-novo', '', 'constructor'])('sem desenho para "%s"', (name) => {
    expect(itemSprite(name)).toBeNull();
  });
});
