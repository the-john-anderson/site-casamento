import { inject, type Provider } from '@angular/core';

import { AudioService, type MusicScene, type SoundEffect } from './audio-service';

/** Repassa tudo ao som do site, menos o `click` que botões e chips tocam sozinhos. */
class WithoutClick implements AudioService {
  private readonly site = inject(AudioService, { skipSelf: true });
  readonly muted = this.site.muted;
  readonly musicMuted = this.site.musicMuted;
  readonly unlocked = this.site.unlocked;

  preload(): void {
    this.site.preload();
  }

  powerOn(): void {
    this.site.powerOn();
  }

  toggleMute(): void {
    this.site.toggleMute();
  }

  toggleMusic(): void {
    this.site.toggleMusic();
  }

  play(effect: SoundEffect): void {
    if (effect !== 'click') {
      this.site.play(effect);
    }
  }

  playCoin(percent: number): void {
    this.site.playCoin(percent);
  }

  setScene(scene: MusicScene): void {
    this.site.setScene(scene);
  }
}

/**
 * `viewProviders: [OWN_SOUNDS]` em quem já escolhe o som de cada clique (abrir a ficha, moedinha,
 * pôr na Mochila, voltar): cala o `click` das peças de dentro, que tocaria dobrado.
 */
export const OWN_SOUNDS: Provider = {
  provide: AudioService,
  useFactory: () => new WithoutClick(),
};
