import { Service, type Type } from '@angular/core';
import { type ActivatedRouteSnapshot, BaseRouteReuseStrategy, type Routes } from '@angular/router';

const BRAND = 'Poké Mart de Casamento';
const loadHome = async (): Promise<Type<unknown>> => (await import('./features/home/home')).Home;

/**
 * `/lojinha` e `/mural` são a mesma página de `/`, já apontadas para a seção: também mostram o
 * PRESS START na entrada e, depois do Start, rolam até ela.
 */
export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: `John & Laila • 29 de Maio de 2027 | ${BRAND}`,
    loadComponent: loadHome,
  },
  {
    path: 'lojinha',
    title: `Lojinha | ${BRAND}`,
    data: { section: 'lojinha' },
    loadComponent: loadHome,
  },
  {
    path: 'mural',
    title: `Mural de recados | ${BRAND}`,
    data: { section: 'mural' },
    loadComponent: loadHome,
  },
  {
    path: 'mochila',
    title: `Sua Mochila | ${BRAND}`,
    loadComponent: () => import('./features/mochila/mochila').then((m) => m.Mochila),
  },
  {
    path: 'pedido/:id',
    title: `Seu pedido | ${BRAND}`,
    loadComponent: () => import('./features/order-status/order-status').then((m) => m.OrderStatus),
  },
  {
    path: 'privacidade',
    title: `Política de Privacidade | ${BRAND}`,
    loadComponent: () => import('./features/legal/privacy').then((m) => m.Privacy),
  },
  {
    path: 'termos',
    title: `Termos de Uso | ${BRAND}`,
    loadComponent: () => import('./features/legal/terms').then((m) => m.Terms),
  },
  {
    path: 'admin',
    title: `Painel dos noivos | ${BRAND}`,
    loadComponent: () => import('./features/admin/admin').then((m) => m.Admin),
  },
  {
    path: '**',
    title: `Página não encontrada | ${BRAND}`,
    loadComponent: () => import('./features/not-found/not-found').then((m) => m.NotFound),
  },
];

/** `/`, `/lojinha` e `/mural` são uma página só: trocar de uma para outra não a recria. */
@Service()
export class HomeReuse extends BaseRouteReuseStrategy {
  override shouldReuseRoute(
    future: ActivatedRouteSnapshot,
    current: ActivatedRouteSnapshot,
  ): boolean {
    return super.shouldReuseRoute(future, current) || (isHome(future) && isHome(current));
  }
}

function isHome({ routeConfig }: ActivatedRouteSnapshot): boolean {
  return routeConfig?.loadComponent === loadHome;
}
