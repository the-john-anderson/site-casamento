import { type Signal } from '@angular/core';

/**
 * Sons da experiência. Nenhum método lança nem devolve promessa a tratar, e todos são seguros
 * antes de `unlock()`, no mudo e no prerender (viram no-op).
 */
export abstract class AudioService {
  abstract readonly muted: Signal<boolean>;
  /** `true` depois que um gesto do convidado liberou o áudio. */
  abstract readonly unlocked: Signal<boolean>;

  /** Chame dentro do handler de um gesto (Press Start). Pode ser chamado mais de uma vez. */
  abstract unlock(): void;
  /** Ligar o som também pede a trilha, para quem entrou sem passar pelo Press Start. */
  abstract toggleMute(): void;

  abstract playClick(): void;
  /**
   * Moedinha do slider: `percent` maior soa mais agudo; acima de 100 toca o som do Overkill.
   * Já tem limite de frequência: pode chamar a cada evento do slider.
   */
  abstract playCoin(percent: number): void;
  abstract playAddToBag(): void;
  /** Com a aba escondida, a fanfarra espera e toca quando o convidado volta. */
  abstract playLevelUp(): void;
  /** Trilha em loop. Pode ser chamado antes de `unlock()`: começa quando o áudio for liberado. */
  abstract startBgm(): void;
}
