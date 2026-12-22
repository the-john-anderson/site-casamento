import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import {
  type ApplicationConfig,
  LOCALE_ID,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideClientHydration, withNoIncrementalHydration } from '@angular/platform-browser';
import {
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withRouterConfig,
} from '@angular/router';

import { routes } from './app.routes';
import { provideAudio } from './core/audio/provide-audio';

registerLocaleData(localePt);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' }),
      // Clicar de novo em "Lojinha" rola até ela mesmo com #lojinha já na URL.
      withRouterConfig({ onSameUrlNavigation: 'reload' }),
    ),
    // A hidratação incremental injetaria scripts inline, que a CSP do nginx bloqueia.
    provideClientHydration(withNoIncrementalHydration()),
    provideAudio(),
    { provide: LOCALE_ID, useValue: 'pt-BR' },
  ],
};
