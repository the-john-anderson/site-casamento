import { nearest } from './frame-math';

/** Imagem pronta para o canvas. */
export interface Drawable {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  release(): void;
}

export interface FrameStoreOptions {
  readonly url: (index: number) => string;
  /** Ordem de download. */
  readonly order: readonly number[];
  readonly concurrency: number;
  readonly onReady: () => void;
  readonly decode?: (blob: Blob) => Promise<Drawable>;
}

/** Um frame de 960x540 descompactado ocupa 2 MB: 72 deles derrubariam a aba num celular simples. */
const MAX_DECODED = 22;
const MAX_DECODING = 3;
/** Um a cada tantos fica sempre descompactado, para um salto na rolagem ter o que mostrar. */
const ANCHOR_EVERY = 16;

/**
 * Baixa os frames comprimidos aos poucos e mantém descompactados só os vizinhos do frame atual.
 */
export class FrameStore {
  private readonly blobs = new Map<number, Blob>();
  private readonly decoded = new Map<number, Drawable>();
  private readonly decoding = new Set<number>();
  private readonly queue: number[];
  private readonly abort = new AbortController();
  private readonly decode: (blob: Blob) => Promise<Drawable>;
  private downloading = 0;
  private running = false;
  private focusIndex = 0;

  constructor(private readonly options: FrameStoreOptions) {
    this.queue = [...options.order];
    this.decode = options.decode ?? decodeFrame;
  }

  /** Continua os downloads e a descompactação. */
  resume(): void {
    if (this.running || this.abort.signal.aborted) {
      return;
    }
    this.running = true;
    this.pump();
    this.fillDecoded();
  }

  /** Fora da tela: para de baixar frames novos e devolve a memória dos descompactados. */
  pause(): void {
    this.running = false;
    this.releaseDecoded();
  }

  destroy(): void {
    this.pause();
    this.abort.abort();
    this.queue.length = 0;
    this.blobs.clear();
  }

  focus(index: number): void {
    if (index !== this.focusIndex) {
      this.focusIndex = index;
      this.fillDecoded();
    }
  }

  /** O frame pedido ou o vizinho mais próximo já pronto. */
  pick(index: number): { readonly index: number; readonly frame: Drawable } | null {
    const best = this.decoded.has(index) ? index : nearest(index, this.decoded.keys());
    const frame = best === null ? undefined : this.decoded.get(best);
    return best === null || !frame ? null : { index: best, frame };
  }

  private pump(): void {
    while (this.running && this.downloading < this.options.concurrency) {
      const index = this.queue.shift();
      if (index === undefined) {
        return;
      }
      this.downloading += 1;
      void this.download(index).finally(() => {
        this.downloading -= 1;
        this.pump();
      });
    }
  }

  private async download(index: number): Promise<void> {
    try {
      const response = await fetch(this.options.url(index), {
        signal: this.abort.signal,
        priority: index === 0 ? 'high' : 'low',
      });
      if (response.ok) {
        const blob = await response.blob();
        if (!this.abort.signal.aborted) {
          this.blobs.set(index, blob);
          this.fillDecoded();
        }
      }
    } catch {
      // Um frame perdido não faz falta: o vizinho mais próximo aparece no lugar.
    }
  }

  /** Os mais próximos do foco, com as âncoras espalhadas logo depois. */
  private wanted(): number[] {
    const byDistance = [...this.blobs.keys()].sort(
      (a, b) => Math.abs(a - this.focusIndex) - Math.abs(b - this.focusIndex),
    );
    const anchors = byDistance.filter((index) => index % ANCHOR_EVERY === 0);
    const neighbours = byDistance.filter((index) => index % ANCHOR_EVERY !== 0);
    return [...neighbours.slice(0, MAX_DECODED - anchors.length), ...anchors].sort(
      (a, b) => Math.abs(a - this.focusIndex) - Math.abs(b - this.focusIndex),
    );
  }

  private fillDecoded(): void {
    if (!this.running) {
      return;
    }
    const wanted = this.wanted();
    for (const index of wanted) {
      if (this.decoding.size >= MAX_DECODING) {
        break;
      }
      const blob = this.blobs.get(index);
      if (blob && !this.decoded.has(index) && !this.decoding.has(index)) {
        this.decoding.add(index);
        void this.decodeInto(index, blob);
      }
    }
    if (this.decoded.size > MAX_DECODED) {
      const keep = new Set(wanted);
      for (const [index, frame] of this.decoded) {
        if (!keep.has(index)) {
          frame.release();
          this.decoded.delete(index);
        }
      }
    }
  }

  private async decodeInto(index: number, blob: Blob): Promise<void> {
    try {
      const frame = await this.decode(blob);
      if (this.running) {
        this.decoded.set(index, frame);
        this.options.onReady();
      } else {
        frame.release();
      }
    } catch {
      // Arquivo corrompido: sai da lista para não ser tentado para sempre.
      this.blobs.delete(index);
    } finally {
      this.decoding.delete(index);
      this.fillDecoded();
    }
  }

  private releaseDecoded(): void {
    for (const frame of this.decoded.values()) {
      frame.release();
    }
    this.decoded.clear();
  }
}

async function decodeFrame(blob: Blob): Promise<Drawable> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    return {
      image: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => {
        bitmap.close();
      },
    };
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return {
      image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => {
        image.removeAttribute('src');
      },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
