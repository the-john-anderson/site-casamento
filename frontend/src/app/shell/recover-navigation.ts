import { DOCUMENT } from '@angular/common';
import { inject } from '@angular/core';
import { type NavigationError } from '@angular/router';

import { Snackbar } from '../shared';

/**
 * Uma aba aberta antes de uma publicação pede um pedaço do site que já saiu do servidor. Abrir o
 * destino por inteiro traz a versão nova. Se a página acabou de abrir, ou se não há rede, isso não
 * ajudaria: o convidado fica sabendo e tenta de novo quando quiser.
 */
export function recoverNavigation({ id, url }: NavigationError): void {
  const window = inject(DOCUMENT).defaultView;
  const snackbar = inject(Snackbar);
  if (id > 1 && window?.navigator.onLine) {
    window.location.assign(url);
    return;
  }
  snackbar.show('Esta parte do site não carregou. Confira sua conexão com a internet.', {
    tone: 'error',
    durationMs: null,
    action: {
      label: 'Tentar de novo',
      run: () => {
        window?.location.assign(url);
      },
    },
  });
}
