import { type Phase } from '../../core/stage/stage';
import { STILL_PROGRESS } from './timeline';
import { BUFFER, canvasBox, feetLine, fitViewport } from './viewport';
import { type Scene } from './world/scene';

export interface StillScenesOptions {
  /** Um canvas por fase, na ordem da história. */
  readonly canvases: readonly HTMLCanvasElement[];
  readonly scene: Pick<Scene, 'paint'>;
  /** Fase que está no meio da tela. */
  readonly onPhase: (phase: Phase) => void;
}

const PHASES: readonly Phase[] = [1, 2, 3];

/**
 * A história para quem pediu menos movimento: três quadros parados, um por fase. Só pinta na
 * abertura e quando o tamanho muda.
 */
export class StillScenes {
  private readonly resizing: ResizeObserver | null = null;
  private readonly watching: IntersectionObserver | null = null;

  constructor(private readonly options: StillScenesOptions) {
    if (typeof ResizeObserver === 'undefined' || typeof IntersectionObserver === 'undefined') {
      this.paint();
      return;
    }
    this.resizing = new ResizeObserver(() => {
      this.paint();
    });
    // Sobra só uma linha no meio da tela: entra uma cena de cada vez.
    this.watching = new IntersectionObserver(
      (entries) => {
        const shown = entries.findLast((entry) => entry.isIntersecting)?.target;
        const phase = PHASES[options.canvases.findIndex((canvas) => shown?.contains(canvas))];
        if (phase !== undefined) {
          options.onPhase(phase);
        }
      },
      { rootMargin: '-50% 0px -50% 0px' },
    );
    for (const canvas of options.canvases) {
      if (canvas.parentElement) {
        this.resizing.observe(canvas.parentElement);
      }
      const act = canvas.closest('.act');
      if (act) {
        this.watching.observe(act);
      }
    }
  }

  destroy(): void {
    this.resizing?.disconnect();
    this.watching?.disconnect();
    for (const canvas of this.options.canvases) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  private paint(): void {
    const dpr = Math.max(window.devicePixelRatio, 1);
    this.options.canvases.forEach((canvas, index) => {
      const host = canvas.parentElement;
      const phase = PHASES[index];
      const context = canvas.getContext('2d', { alpha: false });
      if (!host || !context || phase === undefined) {
        return;
      }
      const viewport = fitViewport(
        Math.round((host.clientWidth || BUFFER.width) * dpr),
        Math.round((host.clientHeight || BUFFER.height) * dpr),
      );
      const { width, height } = viewport;
      if (canvas.width === width && canvas.height === height) {
        return;
      }
      const box = canvasBox(viewport, dpr);
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${box.widthPx}px`;
      canvas.style.height = `${box.heightPx}px`;
      this.options.scene.paint(
        context,
        { width, height, feet: feetLine(width, height) },
        { progress: STILL_PROGRESS[phase], seconds: 0, lively: false },
      );
    });
  }
}
