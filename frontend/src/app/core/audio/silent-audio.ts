import { inject, Service, signal } from '@angular/core';

import { type AudioService } from './audio-service';
import { MutePreference } from './mute-preference';

/** Dublê sem som para testes: guarda só o estado de mudo e de desbloqueio. */
@Service()
export class SilentAudio implements AudioService {
  private readonly preference = inject(MutePreference);
  private readonly unlockedState = signal(false);
  readonly muted = this.preference.muted;
  readonly unlocked = this.unlockedState.asReadonly();

  unlock(): void {
    this.unlockedState.set(true);
  }

  toggleMute(): void {
    this.preference.toggle();
  }

  playClick(): void {
    // Sem som.
  }

  playCoin(): void {
    // Sem som.
  }

  playAddToBag(): void {
    // Sem som.
  }

  playLevelUp(): void {
    // Sem som.
  }

  startBgm(): void {
    // Sem som.
  }
}
