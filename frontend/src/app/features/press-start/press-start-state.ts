import { DOCUMENT } from '@angular/common';
import { inject, Service, signal } from '@angular/core';

import { Stage } from '../../core/stage/stage';

const SESSION_KEY = 'pokemart.start';

/**
 * A tela PRESS START aparece em toda entrada no site. Só fica de fora para quem já apertou Start
 * nesta aba e está recarregando, voltando pelo histórico ou navegando dentro do app.
 */
@Service()
export class PressStartState {
  private readonly stage = inject(Stage);
  private readonly document = inject(DOCUMENT);
  private readonly openState = signal(true);
  readonly open = this.openState.asReadonly();

  /**
   * Chamado depois da hidratação, quando a tela já sabe se fechar: só então o resto da página
   * trava. Devolve `false` se o convidado não precisa apertar Start de novo.
   */
  arm(): boolean {
    const isPassed = isReturning() && rememberedStart();
    // Marca que esconde a tela sem a animação de saída. index.html já a pôs antes do primeiro quadro.
    this.document.documentElement.toggleAttribute('data-started', isPassed);
    this.openState.set(!isPassed);
    this.stage.gateOpen.set(!isPassed);
    return !isPassed;
  }

  /** O convidado apertou Start. */
  start(): void {
    try {
      sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // Armazenamento bloqueado: vale até recarregar.
    }
    this.openState.set(false);
    this.stage.gateOpen.set(false);
  }

  /** A página saiu de cena com a tela ainda aberta, como no botão voltar do navegador. */
  disarm(): void {
    this.stage.gateOpen.set(false);
  }
}

/** Endereço digitado e link de fora são entradas novas, mesmo em uma aba que já passou pelo Start. */
function isReturning(): boolean {
  const [entry] = performance.getEntriesByType('navigation');
  const type = entry && 'type' in entry ? entry.type : null;
  return type === 'reload' || type === 'back_forward';
}

function rememberedStart(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    return false;
  }
}
