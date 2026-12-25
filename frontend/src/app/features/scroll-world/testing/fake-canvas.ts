/** Um `drawImage` anotado: a imagem, onde caiu e com que transparência. */
export interface Drawing {
  readonly image: unknown;
  readonly args: readonly number[];
  readonly alpha: number;
}

/** Contexto 2D de mentira: o jsdom não desenha, então ele só anota o que pediram. */
export class FakeContext {
  readonly drawings: Drawing[] = [];
  readonly rects: { x: number; y: number; color: string }[] = [];
  fillStyle: unknown = '';
  globalAlpha = 1;
  imageSmoothingEnabled = true;

  constructor(readonly canvas: HTMLCanvasElement) {}

  drawImage(image: unknown, ...args: number[]): void {
    this.drawings.push({ image, args, alpha: this.globalAlpha });
  }

  fillRect(x: number, y: number): void {
    this.rects.push({ x, y, color: String(this.fillStyle) });
  }

  createImageData(width: number, height: number): Pick<ImageData, 'data'> {
    return { data: new Uint8ClampedArray(width * height * 4) };
  }

  putImageData(): void {
    // A imagem não interessa aos testes.
  }

  createPattern(): CanvasPattern {
    return {} as CanvasPattern;
  }

  translate(): void {
    // Sem transformação.
  }

  scale(): void {
    // Sem transformação.
  }

  reset(): void {
    this.drawings.length = 0;
    this.rects.length = 0;
  }
}

const contexts = new WeakMap<HTMLCanvasElement, FakeContext>();

export function contextOf(canvas: HTMLCanvasElement): FakeContext {
  let context = contexts.get(canvas);
  if (!context) {
    context = new FakeContext(canvas);
    contexts.set(canvas, context);
  }
  return context;
}

/** Troca `getContext` pelo de mentira. `vi.restoreAllMocks()` desfaz. */
export function stubCanvas(): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return contextOf(this) as unknown as RenderingContext;
  });
}

/** Observadores que o teste dispara na mão. */
export class FakeObservers {
  readonly resize: { notify: () => void; targets: Element[]; active: boolean }[] = [];
  readonly intersection: {
    notify: IntersectionObserverCallback;
    rootMargin: string | undefined;
    targets: Element[];
    active: boolean;
  }[] = [];

  install(): void {
    const { resize, intersection } = this;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly entry;
        constructor(notify: () => void) {
          this.entry = { notify, targets: [] as Element[], active: true };
          resize.push(this.entry);
        }
        observe(target: Element): void {
          this.entry.targets.push(target);
        }
        disconnect(): void {
          this.entry.active = false;
        }
      },
    );
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        private readonly entry;
        constructor(notify: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          this.entry = {
            notify,
            rootMargin: options?.rootMargin,
            targets: [] as Element[],
            active: true,
          };
          intersection.push(this.entry);
        }
        observe(target: Element): void {
          this.entry.targets.push(target);
        }
        disconnect(): void {
          this.entry.active = false;
        }
      },
    );
  }

  resized(): void {
    for (const { notify } of this.resize.filter(({ active }) => active)) {
      notify();
    }
  }

  intersect(target: Element, isIntersecting: boolean): void {
    for (const { notify, targets } of this.intersection.filter(({ active }) => active)) {
      if (targets.includes(target)) {
        notify([{ target, isIntersecting }] as never, {} as IntersectionObserver);
      }
    }
  }
}
