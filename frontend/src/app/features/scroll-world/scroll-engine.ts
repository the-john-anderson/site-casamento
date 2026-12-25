import { hasParticles, progressFromScroll } from './timeline';
import { canvasBox, feetLine, fitViewport, LOW_STAGE } from './viewport';
import { clamp } from './world/color';
import { type Scene, type SceneSize } from './world/scene';

/** Espera entre quadros quando só as partículas mudam: em tela de 60 Hz dá 30 por segundo. */
const PARTICLE_INTERVAL = 22;
/** Maior salto do relógio das partículas. Sem isso as nuvens pulariam depois de uma pausa. */
const MAX_STEP = 100;
/** Duração do deslize cinematográfico entre dois balões da história, em ms. */
const GLIDE_MIN_MS = 620;
const GLIDE_MAX_MS = 1250;
const GLIDE_MS_PER_PROGRESS = 5600;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export interface ScrollEngineOptions {
  /** Seção alta que dá o curso da rolagem. */
  readonly track: HTMLElement;
  /** Palco grudado que ocupa a tela. */
  readonly stage: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly scene: Pick<Scene, 'paint'>;
  /** Permite partículas e animações contínuas; em movimento reduzido fica `false`. */
  readonly lively: boolean;
  /** Chamado só quando o progresso muda (não escreva em signals a cada pixel). */
  readonly onProgress: (progress: number) => void;
}

/**
 * Dirige o canvas da história fora do Angular: um único listener passivo de scroll, um único
 * requestAnimationFrame coalescido e zero leitura de layout durante a rolagem.
 */
export class ScrollEngine {
  private readonly context: CanvasRenderingContext2D | null;
  private readonly listeners = new AbortController();
  private readonly resizing: ResizeObserver;
  private readonly watching: IntersectionObserver;
  private rafId = 0;
  private glideRafId = 0;
  private lastGlideScrollY: number | null = null;
  private onGlideEnd: (() => void) | null = null;
  private timer = 0;
  private visible = false;
  private paused = false;
  private windowWidth = 0;
  private windowHeight = 0;
  private stageHeight = 0;
  /** A página mudou de tamanho neste quadro, e as medidas ainda são as de antes. */
  private stale = false;
  /** A rolagem está dentro do percurso da história (inclusive no STAGE CLEAR!). */
  private inCourse = false;
  private scrollY = 0;
  private trackTop = 0;
  private travel = 0;
  private size: SceneSize = { width: 0, height: 0, feet: 0 };
  private lastProgress = -1;
  private hasPainted = false;
  private lastPaint = 0;
  /** Relógio das partículas, em segundos: só anda enquanto a cena está sendo desenhada. */
  private seconds = 0;

  constructor(private readonly options: ScrollEngineOptions) {
    this.context = options.canvas.getContext('2d', { alpha: false });
    this.resizing = new ResizeObserver(() => {
      this.measure();
    });
    // Caixas que só se encostam contam como visíveis, e o mural começa rente ao fim da história.
    this.watching = new IntersectionObserver(
      (entries) => {
        this.setVisible(entries.at(-1)?.isIntersecting ?? false);
      },
      { rootMargin: '-1px 0px' },
    );
    this.resizing.observe(options.stage);
    this.resizing.observe(options.track);
    // O que muda de altura acima da história muda onde ela começa.
    this.resizing.observe(document.body);
    this.watching.observe(options.track);
    window.addEventListener(
      'scroll',
      () => {
        // Ler a posição refaz o estilo da página: fora da história ninguém precisa dela.
        if (this.visible) {
          this.scrollY = window.scrollY;
          this.schedule();
        }
      },
      { passive: true, signal: this.listeners.signal },
    );
    window.addEventListener(
      'resize',
      () => {
        // No celular a barra do navegador muda innerHeight sem mexer em 100lvh; no desktop o palco muda junto.
        const widthChanged = window.innerWidth !== this.windowWidth;
        const stageResized =
          window.innerHeight !== this.windowHeight &&
          this.options.stage.offsetHeight !== this.stageHeight;
        if (widthChanged || stageResized) {
          this.stale = true;
          this.schedule();
        }
      },
      { signal: this.listeners.signal },
    );
    window.addEventListener(
      'wheel',
      () => {
        this.cancelGlide();
      },
      { passive: true, signal: this.listeners.signal },
    );
    window.addEventListener(
      'touchstart',
      () => {
        this.cancelGlide();
      },
      { passive: true, signal: this.listeners.signal },
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) {
          this.stopLoop();
        } else if (this.visible) {
          this.schedule();
        }
      },
      { signal: this.listeners.signal },
    );
  }

  /** Para o relógio das partículas. A rolagem continua levando a história. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    this.schedule();
  }

  /** Pede um único quadro coalescido, se o palco e a aba estiverem visíveis. */
  schedule(): void {
    this.stopWaiting();
    if (this.visible && !document.hidden && this.rafId === 0) {
      this.rafId = requestAnimationFrame((time) => {
        this.rafId = 0;
        this.tick(time);
      });
    }
  }

  /** `true` enquanto o convidado está na história (antes de descer para o Mural/Lojinha). */
  isStageInteractive(): boolean {
    return this.visible && this.travel > 0 && this.scrollY <= this.trackTop + this.travel + 1;
  }

  /** Interrompe o deslize automático entre balões, devolvendo o controle imediato ao convidado. */
  cancelGlide(): void {
    if (this.glideRafId !== 0) {
      cancelAnimationFrame(this.glideRafId);
      this.glideRafId = 0;
    }
    this.lastGlideScrollY = null;
    const finish = this.onGlideEnd;
    this.onGlideEnd = null;
    finish?.();
  }

  /** Leva a página ao progresso pedido usando as métricas em cache (usado pelo foco no teclado). */
  scrollToProgress(progress: number): void {
    this.cancelGlide();
    const target = Math.round(this.trackTop + clamp(progress) * this.travel);
    window.scrollTo({ top: target, behavior: 'instant' });
  }

  /** Desliza suavemente até o próximo marco, encenando o trecho como um mini-filminho. */
  glideToProgress(targetProgress: number, onDone?: () => void): void {
    this.cancelGlide();
    const goal = clamp(targetProgress);
    const start = progressFromScroll(window.scrollY, this.trackTop, this.travel);
    const span = Math.abs(goal - start);
    if (this.travel <= 0 || span < 0.002) {
      this.scrollToProgress(goal);
      onDone?.();
      return;
    }
    const duration = Math.min(
      GLIDE_MAX_MS,
      Math.max(GLIDE_MIN_MS, Math.round(span * GLIDE_MS_PER_PROGRESS)),
    );
    let startedAt: number | null = null;
    this.lastGlideScrollY = window.scrollY;
    this.onGlideEnd = onDone ?? null;
    const step = (now: number): void => {
      if (this.lastGlideScrollY !== null && Math.abs(window.scrollY - this.lastGlideScrollY) > 2) {
        // Rolagem alterada por fora (barra lateral, voltar do navegador, salto de âncora): cede o controle.
        this.cancelGlide();
        return;
      }
      startedAt ??= now;
      const ratio = clamp((now - startedAt) / duration);
      const current = start + (goal - start) * easeInOutCubic(ratio);
      const target = Math.round(this.trackTop + current * this.travel);
      window.scrollTo({ top: target, behavior: 'instant' });
      this.lastGlideScrollY = target;
      this.scrollY = target;
      this.schedule();
      if (ratio < 1) {
        this.glideRafId = requestAnimationFrame(step);
      } else {
        this.glideRafId = 0;
        this.lastGlideScrollY = null;
        const finish = this.onGlideEnd;
        this.onGlideEnd = null;
        finish?.();
      }
    };
    this.glideRafId = requestAnimationFrame(step);
  }

  destroy(): void {
    this.cancelGlide();
    this.listeners.abort();
    this.resizing.disconnect();
    this.watching.disconnect();
    this.visible = false;
    this.stopLoop();
    this.options.canvas.width = 0;
    this.options.canvas.height = 0;
    this.options.canvas.style.width = '';
    this.options.canvas.style.height = '';
  }

  private setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible && !document.hidden) {
      this.scrollY = window.scrollY;
      this.schedule();
    } else {
      this.stopLoop();
    }
  }

  private stopLoop(): void {
    this.stopWaiting();
    if (this.rafId !== 0) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private stopWaiting(): void {
    if (this.timer !== 0) {
      clearTimeout(this.timer);
      this.timer = 0;
    }
  }

  private hasMotion(progress: number): boolean {
    return this.options.lively && !this.paused && hasParticles(progress);
  }

  private isInCourse(scrollY: number): boolean {
    return (
      this.travel > 0 && scrollY >= this.trackTop && scrollY <= this.trackTop + this.travel + 1
    );
  }

  /** Única leitura de layout: o ResizeObserver chama já na abertura, com o layout do quadro pronto. */
  private measure(): void {
    const { track, stage, canvas } = this.options;
    const rect = track.getBoundingClientRect();
    const previousTravel = this.travel;
    this.windowWidth = window.innerWidth;
    this.windowHeight = window.innerHeight;
    this.stageHeight = stage.offsetHeight;
    this.stale = false;
    this.scrollY = window.scrollY;
    this.trackTop = rect.top + this.scrollY;
    this.travel = Math.max(0, track.offsetHeight - this.stageHeight);
    if (
      this.travel !== previousTravel &&
      previousTravel > 0 &&
      this.visible &&
      this.inCourse &&
      this.lastProgress > 0
    ) {
      // A tela mudou de tamanho no meio ou no fim da história: a cena continua a mesma.
      this.scrollToProgress(this.lastProgress);
      this.scrollY = window.scrollY;
    }

    const dpr = Math.max(window.devicePixelRatio || 1, 1);
    const stageWidth = stage.clientWidth;
    const stageHeight = stage.clientHeight;
    if (stageWidth <= 0 || stageHeight <= 0) {
      this.inCourse = this.isInCourse(this.scrollY);
      return;
    }

    const viewport = fitViewport(Math.round(stageWidth * dpr), Math.round(stageHeight * dpr));
    const box = canvasBox(viewport, dpr);
    const resized = canvas.width !== viewport.width || canvas.height !== viewport.height;
    if (resized) {
      canvas.width = viewport.width;
      canvas.height = viewport.height;
    }
    canvas.style.width = `${box.widthPx}px`;
    canvas.style.height = `${box.heightPx}px`;
    const feet = feetLine(viewport.width, viewport.height, stageHeight < LOW_STAGE);
    const movedFeet = feet !== this.size.feet;
    this.size = { width: viewport.width, height: viewport.height, feet };

    const progress = progressFromScroll(this.scrollY, this.trackTop, this.travel);
    this.inCourse = this.isInCourse(this.scrollY);
    if (resized || movedFeet || !this.hasPainted || progress !== this.lastProgress) {
      this.paint(progress);
      this.hasPainted = true;
      if (progress !== this.lastProgress) {
        this.lastProgress = progress;
        this.options.onProgress(progress);
      }
    }
    if (this.hasMotion(progress)) {
      this.schedule();
    }
  }

  private tick(time: number): void {
    if (!this.visible || document.hidden || this.size.width === 0) {
      return;
    }
    if (this.stale) {
      // O navegador já moveu a página girada. Só no fim deste quadro as medidas voltam a valer.
      this.stale = false;
      this.schedule();
      return;
    }
    const progress = progressFromScroll(this.scrollY, this.trackTop, this.travel);
    this.inCourse = this.isInCourse(this.scrollY);
    const changed = progress !== this.lastProgress || !this.hasPainted;
    const particles = this.hasMotion(progress);

    const elapsed = time - this.lastPaint;
    if (changed || (particles && elapsed >= PARTICLE_INTERVAL)) {
      this.lastPaint = time;
      this.seconds += this.paused ? 0 : Math.min(elapsed, MAX_STEP) / 1000;
      this.paint(progress);
      this.hasPainted = true;
      if (changed) {
        this.lastProgress = progress;
        this.options.onProgress(progress);
      }
    }
    if (particles) {
      // Pedir quadro atrás de quadro acordaria a página em dobro para desenhar só metade deles.
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        this.schedule();
      }, PARTICLE_INTERVAL);
    }
  }

  private paint(progress: number): void {
    if (!this.context || this.size.width === 0) {
      return;
    }
    this.options.scene.paint(this.context, this.size, {
      progress,
      seconds: this.seconds,
      lively: this.options.lively,
    });
  }
}
