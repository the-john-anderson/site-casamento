let next = 0;

/** Id estável dentro da página, para ligar label, dica e erro. */
export function uniqueId(prefix: string): string {
  next += 1;
  return `${prefix}-${next}`;
}
