import { type Catalog, type CatalogItem } from '../../core/api/models';

/**
 * Devolve todos os itens empatados no menor preço do catálogo, seguindo a ordem das categorias na
 * lojinha e, dentro da mesma categoria, a ordem em que aparecem no catálogo.
 */
export function cheapestItems(catalog: Catalog | null): readonly CatalogItem[] {
  const first = catalog?.items[0];
  if (!catalog || !first) {
    return [];
  }
  let lowest = first.price;
  for (const item of catalog.items) {
    if (item.price < lowest) {
      lowest = item.price;
    }
  }
  const categoryRank = new Map(catalog.categories.map((category, index) => [category.id, index]));
  return catalog.items
    .filter((item) => item.price === lowest)
    .sort(
      (a, b) =>
        (categoryRank.get(a.category_id) ?? Number.MAX_SAFE_INTEGER) -
        (categoryRank.get(b.category_id) ?? Number.MAX_SAFE_INTEGER),
    );
}
