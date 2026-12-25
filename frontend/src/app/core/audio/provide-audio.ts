import { isPlatformBrowser } from '@angular/common';
import {
  type EnvironmentProviders,
  inject,
  makeEnvironmentProviders,
  PLATFORM_ID,
} from '@angular/core';

import { AudioService } from './audio-service';
import { SilentAudio } from './silent-audio';
import { ToneAudio } from './tone-audio';

/** Único lugar que escolhe a implementação de áudio: servidor → SilentAudio; navegador → ToneAudio. */
export function provideAudio(): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: AudioService,
      useFactory: (): AudioService =>
        isPlatformBrowser(inject(PLATFORM_ID)) ? inject(ToneAudio) : inject(SilentAudio),
    },
  ]);
}
