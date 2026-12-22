import { type Type } from '@angular/core';
import { type Routes } from '@angular/router';

const BRAND = 'Poké Mart de Casamento';
const loadHome = async (): Promise<Type<unknown>> => (await import('./features/home/home')).Home;

/**
 * `/lojinha` e `/mural` são a mesma página de `/`, já rolada até a seção e sem o Press Start:
 * servem para mandar o link direto no WhatsApp.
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
