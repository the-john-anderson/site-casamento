import { KITCHEN_SPRITES } from './items/cozinha';
import { CLEANING_SPRITES } from './items/faxina';
import { HONEYMOON_SPRITES } from './items/lua-de-mel';
import { HOME_OFFICE_SPRITES } from './items/office';
import { ITEM_PALETTE } from './items/palette';
import { BEDROOM_SPRITES } from './items/quarto';
import { LIVING_ROOM_SPRITES } from './items/sala';
import { type PixelLayer, type PixelRows, toLayers } from './pixel-art';

/** Desenhos de 32x32 pelo campo `sprite` do catálogo. */
export const ITEM_SPRITES: Readonly<Record<string, PixelRows>> = {
  ...LIVING_ROOM_SPRITES,
  ...KITCHEN_SPRITES,
  ...BEDROOM_SPRITES,
  ...HOME_OFFICE_SPRITES,
  ...CLEANING_SPRITES,
  ...HONEYMOON_SPRITES,
};

/** O mesmo produto aparece no cartão, na ficha, na Mochila e no mural: a conta é feita uma vez só. */
const cache = new Map<string, readonly PixelLayer[]>();

/**
 * Desenho de um produto pelo `sprite` do catálogo, ou `null` se ele ainda não tem desenho.
 *
 * Importe este arquivo só com `import()`: ele traz os 15 desenhos, que ficam fora do bundle inicial.
 */
export function itemSprite(name: string): readonly PixelLayer[] | null {
  const cached = cache.get(name);
  if (cached) {
    return cached;
  }
  const rows = Object.hasOwn(ITEM_SPRITES, name) ? ITEM_SPRITES[name] : undefined;
  if (!rows) {
    return null;
  }
  const layers = toLayers(rows, ITEM_PALETTE);
  cache.set(name, layers);
  return layers;
}
