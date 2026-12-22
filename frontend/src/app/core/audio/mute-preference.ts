import { inject, Service, signal } from '@angular/core';

import { BrowserStorage } from '../platform/browser-storage';

const STORAGE_KEY = 'pokemart.mudo';

/** Escolha de mudo, lembrada entre visitas. Qualquer implementação de áudio compartilha esta. */
@Service()
export class MutePreference {
  private readonly storage = inject(BrowserStorage);
  private readonly mutedState = signal(false);
  readonly muted = this.mutedState.asReadonly();

  /** Chamado uma vez pelo app shell, depois da hidratação. */
  restore(): void {
    this.mutedState.set(this.storage.read(STORAGE_KEY) === '1');
  }

  toggle(): void {
    this.mutedState.update((muted) => !muted);
    this.storage.write(STORAGE_KEY, this.mutedState() ? '1' : '0');
  }
}
