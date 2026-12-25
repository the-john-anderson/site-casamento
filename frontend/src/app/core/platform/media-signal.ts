import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, inject, PLATFORM_ID, type Signal, signal } from '@angular/core';

/** Acompanha uma media query. No prerender é sempre `false`. */
export function mediaSignal(query: string): Signal<boolean> {
  const matches = signal(false);
  const window = isPlatformBrowser(inject(PLATFORM_ID)) ? inject(DOCUMENT).defaultView : null;
  if (typeof window?.matchMedia === 'function') {
    const list = window.matchMedia(query);
    matches.set(list.matches);
    const update = (event: MediaQueryListEvent): void => {
      matches.set(event.matches);
    };
    list.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => {
      list.removeEventListener('change', update);
    });
  }
  return matches.asReadonly();
}
