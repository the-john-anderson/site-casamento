import { type EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';

import { AudioService } from './audio-service';
import { WebAudio } from './web-audio';

/** Único lugar que escolhe a implementação de áudio. */
export function provideAudio(): EnvironmentProviders {
  return makeEnvironmentProviders([{ provide: AudioService, useExisting: WebAudio }]);
}
