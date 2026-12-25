/** Tela do jogo, em pixels lógicos: é a largura e a altura que a arte cobre em qualquer aparelho. */
export const BUFFER = { width: 384, height: 216 } as const;

/**
 * Altura com a tela em pé. Com 216 linhas, um celular mostraria só umas 105 colunas: caberiam os
 * noivos, sem cidade em volta. Com 320 cabem cerca de 150.
 */
export const TALL_HEIGHT = 320;

export interface Viewport {
  /** Pixels do aparelho para cada pixel do jogo. Sempre inteiro, para nenhum sair maior que o outro. */
  readonly scale: number;
  /** Recorte central do buffer que aparece na tela. */
  readonly width: number;
  readonly height: number;
}

export interface CanvasBox {
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Menor escala inteira com que o buffer cobre o palco. As medidas são em pixels do aparelho. */
export function fitViewport(deviceWidth: number, deviceHeight: number): Viewport {
  const safeWidth = Math.max(1, deviceWidth);
  const safeHeight = Math.max(1, deviceHeight);
  const rows = safeHeight > safeWidth ? TALL_HEIGHT : BUFFER.height;
  const scale = Math.max(1, Math.ceil(Math.max(safeWidth / BUFFER.width, safeHeight / rows)));
  return {
    scale,
    width: Math.max(1, Math.ceil(safeWidth / scale)),
    height: Math.max(1, Math.ceil(safeHeight / scale)),
  };
}

/**
 * Linha dos pés dos noivos dentro do buffer lógico.
 * Deixa céu livre acima para o placar e a placa final, e calçamento abaixo para o diálogo e pílulas.
 * Com o palco baixo (`low`) os noivos sobem para caber entre o placar e a fala.
 */
export function feetLine(width: number, height: number, low = false): number {
  if (height > width) {
    return Math.round(height * 0.645);
  }
  return Math.round(height * (low ? 0.6 : 0.75));
}

/** Celular deitado, em pixels CSS: a mesma medida do `@media` que põe a fala em duas linhas. */
export const LOW_STAGE = 544;

/** Tamanho CSS exato para que cada pixel lógico ocupe `scale × scale` pixels físicos sem distorção. */
export function canvasBox(viewport: Viewport, devicePixelRatio: number): CanvasBox {
  const dpr = Math.max(devicePixelRatio || 1, 1);
  return {
    widthPx: (viewport.width * viewport.scale) / dpr,
    heightPx: (viewport.height * viewport.scale) / dpr,
  };
}
