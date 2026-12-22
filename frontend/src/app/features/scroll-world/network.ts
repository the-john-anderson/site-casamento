/** A Network Information API só existe em navegadores Chromium e não está nos tipos do DOM. */
interface NetworkHints {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
}

export interface LoadPlan {
  /** Distância entre os frames baixados: 1 baixa todos. */
  readonly stride: number;
  readonly concurrency: number;
}

export function planFor(hints: NetworkHints | undefined): LoadPlan {
  if (hints?.saveData === true || hints?.effectiveType?.endsWith('2g') === true) {
    return { stride: 8, concurrency: 2 };
  }
  if (hints?.effectiveType === '3g') {
    return { stride: 2, concurrency: 3 };
  }
  return { stride: 1, concurrency: 5 };
}

export function networkHints(): NetworkHints | undefined {
  return (navigator as Navigator & { readonly connection?: NetworkHints }).connection;
}
