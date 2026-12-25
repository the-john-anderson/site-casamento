import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { NavigationError } from '@angular/router';

import { Snackbar } from '../shared';
import { recoverNavigation } from './recover-navigation';

describe('recoverNavigation', () => {
  const assign = vi.fn();
  let onLine: boolean;

  /** `id` conta as navegações desde que a página abriu: a primeira é 1. */
  function failAt(id: number): void {
    const error = new NavigationError(id, '/mochila', new TypeError('Failed to fetch module'));
    TestBed.runInInjectionContext(() => {
      recoverNavigation(error);
    });
  }

  beforeEach(() => {
    assign.mockReset();
    onLine = true;
    const window = {
      location: { assign },
      get navigator() {
        return { onLine };
      },
    };
    const fake: unknown = Object.create(document, { defaultView: { value: window } });
    TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: fake }] });
  });

  it('abre o destino por inteiro: a aba pode ser de antes da última publicação', () => {
    failAt(2);
    expect(assign).toHaveBeenCalledExactlyOnceWith('/mochila');
    expect(TestBed.inject(Snackbar).message()).toBeNull();
  });

  it.each([
    ['a página acabou de abrir', 1, true],
    ['não há rede', 2, false],
  ])('avisa e espera o convidado quando %s', (_reason, id, online) => {
    onLine = online;
    failAt(id);
    expect(assign).not.toHaveBeenCalled();
    const message = TestBed.inject(Snackbar).message();
    expect([message?.tone, message?.text]).toEqual([
      'error',
      'Esta parte do site não carregou. Confira sua conexão com a internet.',
    ]);
    message?.action?.run();
    expect(assign).toHaveBeenCalledExactlyOnceWith('/mochila');
  });
});
