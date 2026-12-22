import { approach, coverSource, frameAt, scrollProgress } from './frame-math';
import { type FrameStore } from './frame-store';

/** Acima de 2 o ganho não aparece em pixel art e o custo por quadro quadruplica. */
const MAX_DPR = 2;
const TIME_CONSTANT_MS = 95;
const SETTLE_FRAMES = 0.05;
/** Depois de uma pausa (aba escondida, tela travada) o primeiro delta não vira um salto. */
const MAX_DELTA_MS = 64;
/**
 * Topo da tela que não conta como palco visível: a barra superior e a folga das âncoras (80px).
 * Sem isto, quem para em `#lojinha` deixa uma fresta do palco à vista e baixa a história inteira.
 */
const HIDDEN_TOP_PX = 96;

export interface ScrollEngineOptions {
  /** Seção alta que dá o curso da rolagem. */
  readonly track: HTMLElement;
  /** Palco grudado que ocupa a tela. */
  readonly stage: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly frameCount: number;
  readonly frames: Pick<FrameStore, 'resume' | 'pause' | 'destroy' | 'focus' | 'pick'>;
  /** Chamado a cada quadro com o frame suavizado. Não escreva em signals aqui. */
  readonly onFrame: (frame: number) => void;
}

/**
 * Liga a rolagem aos frames. O laço de requestAnimationFrame só existe enquanto o palco está na
 * tela e ainda há movimento a suavizar; parado ou fora da tela, o custo é zero.
 */
export class ScrollEngine {
  private readonly context: CanvasRenderingContext2D | null;
  private readonly listeners = new AbortController();
  private readonly resizing: ResizeObserver;
  private readonly watching: IntersectionObserver;
  private request = 0;
  private lastTime: number | null = null;
  private current: number | null = null;
  private drawn = -1;
  private visible = false;
  private stickyTop = 0;

  constructor(private readonly options: ScrollEngineOptions) {
    this.context = options.canvas.getContext('2d', { alpha: false });
    this.resizing = new ResizeObserver(() => {
      this.resize();
    });
    this.watching = new IntersectionObserver(
      (entries) => {
        this.setVisible(entries.at(-1)?.isIntersecting ?? false);
      },
      { rootMargin: `-${HIDDEN_TOP_PX}px 0px 0px 0px` },
    );
    this.resizing.observe(options.stage);
    this.watching.observe(options.track);
    window.addEventListener(
      'scroll',
      () => {
        this.wake();
      },
      { passive: true, signal: this.listeners.signal },
    );
  }

  /** Pede um quadro. Chamado também quando um frame novo fica pronto. */
  wake(): void {
    if (this.visible && this.request === 0) {
      this.request = requestAnimationFrame((time) => {
        this.request = 0;
        this.tick(time);
      });
    }
  }

  destroy(): void {
    this.listeners.abort();
    this.resizing.disconnect();
    this.watching.disconnect();
    this.setVisible(false);
    this.options.frames.destroy();
    // Zerar o tamanho devolve a memória do canvas na hora, inclusive no Safari.
    this.options.canvas.width = 0;
    this.options.canvas.height = 0;
  }

  private setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) {
      this.options.frames.resume();
      this.wake();
    } else {
      cancelAnimationFrame(this.request);
      this.request = 0;
      this.lastTime = null;
      // Ao voltar, começa já no lugar certo em vez de correr a história inteira.
      this.current = null;
      this.options.frames.pause();
    }
  }

  private resize(): void {
    const { canvas, stage } = this.options;
    this.stickyTop = Number.parseFloat(getComputedStyle(stage).top) || 0;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const width = Math.round(stage.clientWidth * ratio);
    const height = Math.round(stage.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      // Mudar o tamanho apaga o canvas: redesenha antes da próxima pintura para não piscar. Sem
      // frame pronto, o CSS esconde o canvas e o <img> do frame 0 volta a aparecer.
      this.drawn = -1;
      delete canvas.dataset['frame'];
      this.draw(this.current ?? this.target());
    }
    this.wake();
  }

  private target(): number {
    const { track, stage, frameCount } = this.options;
    const scrolled = this.stickyTop - track.getBoundingClientRect().top;
    return frameAt(scrollProgress(scrolled, track.offsetHeight - stage.offsetHeight), frameCount);
  }

  private tick(time: number): void {
    const target = this.target();
    const delta = Math.min(time - (this.lastTime ?? time), MAX_DELTA_MS);
    this.lastTime = time;
    this.current =
      this.current === null
        ? target
        : approach(this.current, target, delta, TIME_CONSTANT_MS, SETTLE_FRAMES);
    this.draw(this.current);
    this.options.onFrame(this.current);
    if (this.current === target) {
      this.lastTime = null;
    } else {
      this.wake();
    }
  }

  private draw(position: number): void {
    const { canvas, frames } = this.options;
    const index = Math.round(position);
    frames.focus(index);
    const picked = frames.pick(index);
    if (!this.context || !picked || picked.index === this.drawn || canvas.width === 0) {
      return;
    }
    const { frame } = picked;
    const source = coverSource(frame, canvas);
    this.context.imageSmoothingEnabled = false;
    this.context.drawImage(
      frame.image,
      source.x,
      source.y,
      source.width,
      source.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    this.drawn = picked.index;
    canvas.dataset['frame'] = String(picked.index);
  }
}
