import { inject, Service, signal } from '@angular/core';

import { AudioPreference } from './audio-preference';
import { AudioService } from './audio-service';

/** Dublê sem som para o prerender e os testes: guarda só as preferências e o desbloqueio. */
@Service()
export class SilentAudio extends AudioService {
  private readonly preference = inject(AudioPreference);
  private readonly unlockedState = signal(false);
  override readonly muted = this.preference.muted;
  override readonly musicMuted = this.preference.musicMuted;
  override readonly unlocked = this.unlockedState.asReadonly();

  override preload(): void {
    // Sem som.
  }

  override powerOn(): void {
    this.unlockedState.set(true);
  }

  override toggleMute(): void {
    this.preference.toggleMute();
  }

  override toggleMusic(): void {
    this.preference.toggleMusic();
  }

  override play(): void {
    // Sem som.
  }

  override playCoin(): void {
    // Sem som.
  }

  override setScene(): void {
    // Sem som.
  }
}
