import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';

import { AudioService } from '../../core/audio/audio-service';
import { mediaSignal } from '../../core/platform/media-signal';
import { SectionScroller } from '../../core/stage/section-scroller';
import { type Phase, Stage } from '../../core/stage/stage';
import { Button, CoupleNames, Icon, Motion, PixelFrame } from '../../shared';
import { Couple, type CouplePose } from '../../shared/ui/couple';
import { ScrollEngine } from './scroll-engine';
import { whenIdle } from './prepare';
import { StillScenes } from './still-scenes';
import { StoryNav } from './story-nav';
import { BEAT_TARGETS, FINALE_LINE, lineAt, phaseAt } from './timeline';
import { Scene } from './world/scene';

/** Zoom de 400%: não cabe fala por cima da cena. A mesma condição está em scroll-world.css. */
const TINY_SCREEN = '(height < 20rem) and (width < 35rem)';
/** Velocidade da máquina de escrever RPG nos balões da história (~62 caracteres por segundo). */
const TYPEWRITER_MS = 16;

interface StoryBeat {
  readonly line: number;
  readonly speaker: string;
  readonly text: string;
}

interface StoryChapter {
  readonly phase: Phase;
  readonly code: string;
  readonly title: string;
  readonly sceneAlt: string;
  /** Pose dos noivos na cena de quem está sem JavaScript, onde não há canvas. */
  readonly pose: CouplePose;
  readonly beats: readonly StoryBeat[];
}

const CHAPTERS: readonly StoryChapter[] = [
  {
    phase: 1,
    code: 'FASE 1-1',
    title: 'Praça da Vila do Sim',
    sceneAlt:
      'Praça ensolarada de cidade 16-bit com casinhas, torre do relógio, blocos de interrogação, moedas girando e a placa Vila do Sim. John e Laila se encontram no centro sob um coração pixelado.',
    pose: 'front',
    beats: [
      {
        line: 0,
        speaker: 'FASE 1-1 · PRAÇA DA VILA',
        text: 'Dois jogadores, uma praça e nenhum tutorial lido. Spoiler: deu certo.',
      },
      {
        line: 1,
        speaker: 'ENCONTRO!',
        text: 'John veio da esquerda, Laila da direita. Em três segundos já estavam dividindo a pipoca e os planos.',
      },
      {
        line: 2,
        speaker: 'PARTY FORMADA',
        text: 'Modo cooperativo desbloqueado! Daqui em diante, nem o filme de sexta alguém escolhe sozinho.',
      },
    ],
  },
  {
    phase: 2,
    code: 'FASE 1-2',
    title: 'Mirante do Pôr do Sol',
    sceneAlt:
      'Mirante à beira da baía ao pôr do sol em tons de laranja, coral e violeta, com lanternas acesas e estrelas surgindo. John se ajoelha com anel cintilante e Laila responde com coração.',
    pose: 'hold',
    beats: [
      {
        line: 3,
        speaker: 'FASE 1-2 · MIRANTE DO PÔR DO SOL',
        text: 'Fim de tarde, lanternas acesas e trilha de chefão final... só que o chefão era criar coragem.',
      },
      {
        line: 4,
        speaker: 'JOHN USOU: PEDIDO!',
        text: 'Um joelho no chão, caixinha aberta e anel com brilho de item lendário. Laila: “!”',
      },
      {
        line: 5,
        speaker: 'CRÍTICO DE FELICIDADE!',
        text: 'A resposta foi SIM antes mesmo do diálogo terminar. Corações no máximo!',
      },
    ],
  },
  {
    phase: 3,
    code: 'FASE 1-3',
    title: 'Altar das Estrelas',
    sceneAlt:
      'Templo-castelo iluminado à noite com arco florido, bandeirinhas coloridas, lua crescente, confete e fogos pixelados. John e Laila celebram de mãos dadas no tapete vermelho.',
    pose: 'cheer',
    beats: [
      {
        line: 6,
        speaker: 'FASE 1-3 · ALTAR DAS ESTRELAS',
        text: 'Próxima parada: o altar. Contamos com você na torcida, no Mural e na Poké Mart!',
      },
    ],
  },
];

const BEAT_TEXTS: readonly string[] = CHAPTERS.flatMap((chapter) =>
  chapter.beats.map((beat) => beat.text),
);
const BEAT_INDICES: readonly number[] = BEAT_TEXTS.map((_, index) => index);

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target.closest('input, textarea, select, [contenteditable="true"], dialog') !== null
  );
}

function isInteractiveControl(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('button, a, summary') !== null;
}

@Component({
  selector: 'app-scroll-world',
  imports: [Button, Couple, CoupleNames, Icon, PixelFrame, StoryNav],
  templateUrl: './scroll-world.html',
  styleUrl: './scroll-world.css',
})
export class ScrollWorld {
  private readonly motion = inject(Motion);
  private readonly stage = inject(Stage);
  private readonly audio = inject(AudioService);
  private readonly scroller = inject(SectionScroller);
  private readonly tiny = mediaSignal(TINY_SCREEN);

  protected readonly chapters = CHAPTERS;
  protected readonly totalBeats = BEAT_TEXTS.length;
  protected readonly beatIndices = BEAT_INDICES;
  protected readonly finaleLine = FINALE_LINE;
  protected readonly phase = this.stage.phase.asReadonly();
  /** Índice do balão ativo (`0..6`) ou `7` no `STAGE CLEAR!`. Só muda quando troca a fala. */
  protected readonly activeLine = signal(0);
  /** Já há JavaScript para pintar os canvas: os noivos em SVG podem sair. */
  protected readonly started = signal(false);

  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');
  private readonly stageEl = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly progressFill = viewChild.required<ElementRef<HTMLElement>>('progressFill');
  private readonly stillCanvases = viewChildren<ElementRef<HTMLCanvasElement>>('stillCanvas');
  private readonly speechLines = viewChildren<ElementRef<HTMLElement>>('speechLine');

  private scene: Scene | null = null;
  private cancelPreparation: () => void = () => undefined;
  private engine: ScrollEngine | null = null;
  private stills: StillScenes | null = null;
  /** A posição em que a página abre não é avanço de fase, então não toca nada. */
  private settled = false;
  private currentLine = 0;
  private shownProgress = -1;
  private glideTarget: number | null = null;
  private glideToken = 0;
  private typingRafId = 0;
  private typingLine: HTMLElement | null = null;

  constructor() {
    const injector = inject(Injector);
    const destroyRef = inject(DestroyRef);
    const listeners = new AbortController();
    afterNextRender(() => {
      this.started.set(true);
      const stageNode = this.stageEl().nativeElement;
      // Clicar na caixa de texto enquanto ela digita completa a frase na hora, como nos RPGs.
      stageNode.addEventListener(
        'click',
        (event) => {
          if (event.target instanceof Element && event.target.closest('.dialogue') !== null) {
            this.finishTyping();
          }
        },
        { signal: listeners.signal },
      );
      window.addEventListener(
        'keydown',
        (event) => {
          this.onKeydown(event);
        },
        { signal: listeners.signal },
      );
      // Acompanha mudanças em `prefers-reduced-motion` com a página aberta.
      effect(
        () => {
          this.motion.reduced();
          const moving = this.motion.enabled() && !this.tiny();
          untracked(() => {
            this.stop();
            this.start(moving);
          });
        },
        { injector },
      );
      effect(
        () => {
          this.engine?.setPaused(this.motion.paused());
        },
        { injector },
      );
      // Assim que a cortina inicial sobe, o primeiro balão digita na frente do convidado.
      let wasOpen = true;
      effect(
        () => {
          const open = this.stage.gateOpen();
          if (wasOpen && !open) {
            untracked(() => {
              if (this.engine && this.currentLine < FINALE_LINE) {
                this.startTyping(this.currentLine);
              }
            });
          }
          wasOpen = open;
        },
        { injector },
      );
    });
    destroyRef.onDestroy(() => {
      listeners.abort();
      this.cancelPreparation();
      this.stop();
      // Quem volta à página recomeça da praça, e a trilha lê a fase daqui.
      this.stage.phase.set(1);
    });
  }

  protected goToMural(event: MouseEvent): void {
    this.engine?.cancelGlide();
    this.scroller.follow(event, 'mural', 'instant');
  }

  /** Avança ou volta um balão da história, encenando o trecho como um mini-filminho. */
  protected step(delta: -1 | 1): void {
    if (!this.engine) {
      return;
    }
    const base = this.glideTarget ?? this.currentLine;
    const next = Math.min(FINALE_LINE, Math.max(0, base + delta));
    if (next === base && this.glideTarget === null) {
      return;
    }
    const targetProgress = BEAT_TARGETS[next];
    if (targetProgress === undefined) {
      return;
    }
    this.audio.play(delta > 0 ? 'click' : 'back');
    const token = ++this.glideToken;
    this.glideTarget = next;
    this.engine.glideToProgress(targetProgress, () => {
      if (this.glideToken === token) {
        this.glideTarget = null;
      }
    });
  }

  /** Focar o CTA do altar pelo teclado leva a história até o fim para o botão ficar visível. */
  protected revealFinale(): void {
    if (this.engine && this.currentLine < FINALE_LINE) {
      this.glideTarget = null;
      this.engine.scrollToProgress(1);
    }
  }

  private onKeydown(event: KeyboardEvent): void {
    if (
      event.defaultPrevented ||
      !this.engine ||
      this.stage.gateOpen() ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      !this.engine.isStageInteractive() ||
      isTypingTarget(event.target) ||
      document.querySelector('dialog[open]') !== null
    ) {
      return;
    }
    if (event.key === 'ArrowRight') {
      if (this.currentLine < FINALE_LINE) {
        event.preventDefault();
        if (!event.repeat) {
          this.step(1);
        }
      }
    } else if (event.key === 'ArrowLeft') {
      if (this.currentLine > 0) {
        event.preventDefault();
        if (!event.repeat) {
          this.step(-1);
        }
      }
    } else if (event.key === 'ArrowDown') {
      if (this.currentLine < FINALE_LINE) {
        event.preventDefault();
        if (!event.repeat) {
          this.step(1);
        }
      }
    } else if (event.key === 'ArrowUp') {
      if (this.currentLine > 0) {
        event.preventDefault();
        if (!event.repeat) {
          this.step(-1);
        }
      }
    } else if (event.key === ' ' && !isInteractiveControl(event.target)) {
      if (this.currentLine < FINALE_LINE) {
        event.preventDefault();
        if (!event.repeat) {
          this.step(1);
        }
      }
    }
  }

  private getScene(): Scene {
    if (!this.scene) {
      this.scene = new Scene();
      this.cancelPreparation = whenIdle(this.scene);
    }
    return this.scene;
  }

  private start(moving: boolean): void {
    const canMove =
      moving &&
      typeof ResizeObserver !== 'undefined' &&
      typeof IntersectionObserver !== 'undefined';
    if (canMove) {
      this.engine = new ScrollEngine({
        track: this.track().nativeElement,
        stage: this.stageEl().nativeElement,
        canvas: this.canvas().nativeElement,
        scene: this.getScene(),
        lively: true,
        onProgress: (progress) => {
          this.applyProgress(progress);
        },
      });
      this.engine.setPaused(this.motion.paused());
    } else {
      this.stills = new StillScenes({
        canvases: this.stillCanvases().map(({ nativeElement }) => nativeElement),
        scene: this.getScene(),
        onPhase: (phase) => {
          this.enterPhase(phase, true);
        },
      });
    }
  }

  private stop(): void {
    this.finishTyping();
    this.settled = false;
    this.glideTarget = null;
    this.engine?.destroy();
    this.stills?.destroy();
    this.engine = null;
    this.stills = null;
  }

  /** Placar e falas vão direto para o DOM: por aqui passa cada quadro da rolagem. */
  private applyProgress(progress: number): void {
    if (this.scroller.gliding) {
      this.engine?.cancelGlide();
    }
    const rounded = Math.round(progress * 500) / 500;
    if (rounded !== this.shownProgress) {
      this.shownProgress = rounded;
      this.progressFill().nativeElement.style.transform = `scaleX(${rounded})`;
    }
    const line = lineAt(progress);
    if (line !== this.currentLine) {
      const direction = line >= this.currentLine ? 'forward' : 'back';
      this.currentLine = line;
      const stageNode = this.stageEl().nativeElement;
      stageNode.dataset['dir'] = direction;
      stageNode.dataset['line'] = String(line);
      this.activeLine.set(line);
      if (line < FINALE_LINE && !this.stage.gateOpen()) {
        this.startTyping(line);
      } else {
        this.finishTyping();
      }
    }
    // Quem pula a história, de uma vez ou deslizando por ela, não ouve a passagem de fase.
    this.enterPhase(phaseAt(progress), progress < 1 && !this.scroller.gliding);
  }

  private enterPhase(phase: Phase, played: boolean): void {
    const previous = this.phase();
    const advanced = this.settled && phase === previous + 1;
    this.settled = true;
    if (phase === previous) {
      return;
    }
    this.stage.phase.set(phase);
    if (advanced && played) {
      this.audio.play('phase');
    }
  }

  private startTyping(lineIndex: number): void {
    this.finishTyping();
    if (!this.motion.enabled() || typeof requestAnimationFrame === 'undefined') {
      return;
    }
    const text = BEAT_TEXTS[lineIndex];
    const speech = this.speechLines().find(
      ({ nativeElement }) => nativeElement.dataset['beat'] === String(lineIndex),
    )?.nativeElement;
    const typed = speech?.querySelector<HTMLElement>('.speech-typed');
    if (!text || !speech || !typed) {
      return;
    }
    const chars = Array.from(text);
    let shown = 0;
    let startedAt: number | null = null;
    this.typingLine = speech;
    speech.setAttribute('data-typing', '');
    typed.textContent = '';

    const tick = (now: number): void => {
      startedAt ??= now;
      const next = Math.min(chars.length, Math.floor((now - startedAt) / TYPEWRITER_MS) + 1);
      if (next !== shown) {
        shown = next;
        typed.textContent = chars.slice(0, shown).join('');
      }
      if (shown < chars.length) {
        this.typingRafId = requestAnimationFrame(tick);
      } else {
        this.finishTyping();
      }
    };
    this.typingRafId = requestAnimationFrame(tick);
  }

  private finishTyping(): void {
    if (this.typingRafId !== 0) {
      cancelAnimationFrame(this.typingRafId);
      this.typingRafId = 0;
    }
    if (this.typingLine) {
      const typed = this.typingLine.querySelector<HTMLElement>('.speech-typed');
      if (typed) {
        typed.textContent = '';
      }
      this.typingLine.removeAttribute('data-typing');
      this.typingLine = null;
    }
  }
}
