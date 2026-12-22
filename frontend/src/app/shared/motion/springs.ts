import { spring } from 'animejs';

type Spring = ReturnType<typeof spring>;

/*
 * Molas espaciais do MD3 Expressive (massa 1). Cada chamada cria uma mola nova: no Anime.js v5
 * a instância guarda a animação dona, então não dá para compartilhar uma entre animações.
 */

/** Elementos pequenos: botões, chips, badge. */
export const springFast = (): Spring => spring({ mass: 1, stiffness: 800, damping: 34 });
/** Cards, diálogos, itens de lista. */
export const springDefault = (): Spring => spring({ mass: 1, stiffness: 380, damping: 28 });
/** Tela inteira e entradas dramáticas. */
export const springSlow = (): Spring => spring({ mass: 1, stiffness: 200, damping: 20 });
