import { RenderMode, type ServerRoute } from '@angular/ssr';

/** O que não é pré-renderizado sai do `index.csr.html`, servido pelo nginx como fallback. */
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  { path: 'lojinha', renderMode: RenderMode.Prerender },
  { path: 'mural', renderMode: RenderMode.Prerender },
  { path: 'privacidade', renderMode: RenderMode.Prerender },
  { path: 'termos', renderMode: RenderMode.Prerender },
  { path: '**', renderMode: RenderMode.Client },
];
