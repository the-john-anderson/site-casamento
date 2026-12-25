import { type Signal } from '@angular/core';

/**
 * Efeitos da interface, todos afinados com a trilha:
 * - `click`: pílulas, botões, abas e categorias;
 * - `phase`: a história avançou de fase (tem intervalo mínimo próprio);
 * - `inspect`: abrir a ficha de um produto;
 * - `broke`: o modo "Tô sem dinheiro";
 * - `add-to-bag`: moeda dupla ao pôr na Mochila;
 * - `back`: remover, fechar ou cancelar;
 * - `message-common` e `message-immortal`: escolher o tipo de recado;
 * - `level-up`: pagamento confirmado, abaixando a trilha enquanto toca.
 */
export type SoundEffect =
  | 'click'
  | 'phase'
  | 'inspect'
  | 'broke'
  | 'add-to-bag'
  | 'back'
  | 'message-common'
  | 'message-immortal'
  | 'level-up';

/**
 * Momento da trilha. Cada um soma uma camada à anterior: `title` e `phase-1` são a melodia suave,
 * `phase-2` traz o baixo e os arpejos, `phase-3` a percussão e as cordas, `shop` a orquestra cheia.
 * `checkout` é a música baixinha da hora de pagar.
 */
export type MusicScene = 'title' | 'phase-1' | 'phase-2' | 'phase-3' | 'shop' | 'checkout';

/**
 * Sons da experiência. Nenhum método lança nem devolve promessa a tratar, e todos são seguros
 * antes do primeiro gesto, no mudo e no prerender (viram no-op).
 */
export abstract class AudioService {
  /** Tudo mudo: música e efeitos. */
  abstract readonly muted: Signal<boolean>;
  /** Só a música desligada; os efeitos continuam. */
  abstract readonly musicMuted: Signal<boolean>;
  /** `true` depois que um gesto do convidado liberou o áudio. */
  abstract readonly unlocked: Signal<boolean>;

  /** Baixa o motor musical antes da hora, para o PRESS START tocar no mesmo instante do toque. */
  abstract preload(): void;
  /**
   * PRESS START: chame dentro do handler do gesto. Libera o áudio, toca o acorde de ligar o
   * console e já começa a trilha.
   */
  abstract powerOn(): void;
  /** Ligar o som também pede a trilha, para quem entrou sem passar pelo PRESS START. */
  abstract toggleMute(): void;
  abstract toggleMusic(): void;

  /** Com a aba escondida, o `level-up` espera e toca quando o convidado volta. */
  abstract play(effect: SoundEffect): void;
  /**
   * Moedinha do slider: `percent` maior soa mais agudo; acima de 100 toca a fanfarra secreta do
   * Overkill. Já tem limite de frequência: pode chamar a cada evento do slider.
   */
  abstract playCoin(percent: number): void;
  /** Troca as camadas da trilha no próximo meio compasso, sem recomeçar a música. */
  abstract setScene(scene: MusicScene): void;
}
