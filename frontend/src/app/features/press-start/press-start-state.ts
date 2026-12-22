import { isPlatformBrowser } from '@angular/common';
import { computed, inject, PLATFORM_ID, Service, signal } from '@angular/core';

const SESSION_KEY = 'pokemart.start';

/** O overlay aparece uma vez por sessão: voltar da Mochila ou recarregar não o mostra de novo. */
@Service()
export class PressStartState {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly openState = signal(true);
  private readonly armedState = signal(false);
  readonly open = this.openState.asReadonly();
  /**
   * O resto da página só trava depois que o overlay sabe se fechar. Assim o HTML pré-renderizado
   * nunca prende quem está sem JavaScript.
   */
  readonly blocking = computed(() => this.openState() && this.armedState());

  /** Chamado depois da hidratação. Devolve `true` se o convidado já apertou Start nesta sessão. */
  arm(): boolean {
    const remembered = this.openState() && this.session('read');
    if (remembered) {
      this.openState.set(false);
    }
    this.armedState.set(true);
    return remembered;
  }

  /** O convidado apertou Start: vale para a sessão inteira. */
  start(): void {
    this.session('write');
    this.openState.set(false);
  }

  /** Fecha só agora, para quem chegou por um link direto. */
  dismiss(): void {
    this.openState.set(false);
  }

  private session(action: 'read' | 'write'): boolean {
    if (!this.isBrowser) {
      return false;
    }
    try {
      if (action === 'write') {
        sessionStorage.setItem(SESSION_KEY, '1');
      }
      return sessionStorage.getItem(SESSION_KEY) === '1';
    } catch {
      // Armazenamento bloqueado: a tela de título só volta a aparecer ao recarregar.
      return false;
    }
  }
}
