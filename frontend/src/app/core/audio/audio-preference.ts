import { inject, Service, signal } from '@angular/core';

import { BrowserStorage } from '../platform/browser-storage';

export const MUTED_KEY = 'pokemart.audio.mudo';
export const MUSIC_MUTED_KEY = 'pokemart.audio.sem-musica';

/**
 * Escolhas de som, lembradas entre visitas. O padrão é ligado: só fica mudo quem tocou na pílula
 * de áudio. Qualquer implementação de áudio compartilha estas.
 */
@Service()
export class AudioPreference {
  private readonly storage = inject(BrowserStorage);
  private readonly mutedState = signal(false);
  private readonly musicMutedState = signal(false);
  readonly muted = this.mutedState.asReadonly();
  readonly musicMuted = this.musicMutedState.asReadonly();

  /** Chamado uma vez pelo app shell, depois da hidratação. */
  restore(): void {
    this.mutedState.set(this.storage.read(MUTED_KEY) === '1');
    this.musicMutedState.set(this.storage.read(MUSIC_MUTED_KEY) === '1');
  }

  toggleMute(): void {
    this.mutedState.update((muted) => !muted);
    this.storage.write(MUTED_KEY, this.mutedState() ? '1' : '0');
  }

  toggleMusic(): void {
    this.musicMutedState.update((muted) => !muted);
    this.storage.write(MUSIC_MUTED_KEY, this.musicMutedState() ? '1' : '0');
  }
}
