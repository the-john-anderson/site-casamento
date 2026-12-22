import { isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID, Service } from '@angular/core';

/**
 * localStorage que nunca lança: no prerender, em aba anônima ou com cota cheia vira memória vazia.
 * Nunca grave aqui recado, nome, CPF, e-mail ou cartão.
 */
@Service()
export class BrowserStorage {
  private readonly storage = isPlatformBrowser(inject(PLATFORM_ID)) ? openStorage() : null;

  read(key: string): string | null {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  write(key: string, value: string): void {
    try {
      this.storage?.setItem(key, value);
    } catch {
      // Sem persistência a Mochila continua valendo até a aba fechar.
    }
  }
}

function openStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
