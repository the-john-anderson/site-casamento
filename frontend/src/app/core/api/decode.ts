/**
 * Validação em runtime das respostas: um decoder recebe `unknown` e devolve o tipo ou lança.
 * A mensagem leva só o caminho do campo, nunca o valor recebido.
 */
export type Decoder<T> = (value: unknown, path: string) => T;
export type Decoded<D> = D extends Decoder<infer T> ? T : never;

export class DecodeError extends Error {
  override readonly name = 'DecodeError';

  constructor(
    readonly path: string,
    expected: string,
  ) {
    super(`Resposta fora do contrato em ${path || 'raiz'}: esperava ${expected}.`);
  }
}

export const string: Decoder<string> = (value, path) => {
  if (typeof value !== 'string') {
    throw new DecodeError(path, 'texto');
  }
  return value;
};

export const boolean: Decoder<boolean> = (value, path) => {
  if (typeof value !== 'boolean') {
    throw new DecodeError(path, 'booleano');
  }
  return value;
};

export function integer(min = 0, max = Number.MAX_SAFE_INTEGER): Decoder<number> {
  return (value, path) => {
    if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) {
      throw new DecodeError(path, `inteiro entre ${min} e ${max}`);
    }
    return value as number;
  };
}

export function matching(pattern: RegExp, expected: string): Decoder<string> {
  return (value, path) => {
    const text = string(value, path);
    if (!pattern.test(text)) {
      throw new DecodeError(path, expected);
    }
    return text;
  };
}

export function oneOf<const T extends string>(options: readonly T[]): Decoder<T> {
  return (value, path) => {
    const found = options.find((option) => option === value);
    if (found === undefined) {
      throw new DecodeError(path, options.join(' | '));
    }
    return found;
  };
}

export function nullable<T>(decoder: Decoder<T>): Decoder<T | null> {
  return (value, path) => (value === null ? null : decoder(value, path));
}

export function array<T>(decoder: Decoder<T>): Decoder<readonly T[]> {
  return (value, path) => {
    if (!Array.isArray(value)) {
      throw new DecodeError(path, 'lista');
    }
    return value.map((entry: unknown, index) => decoder(entry, `${path}[${index}]`));
  };
}

/** Campos a mais são ignorados, para o backend poder evoluir antes do frontend. */
export function object<S extends Record<string, Decoder<unknown>>>(
  shape: S,
): Decoder<{ readonly [K in keyof S]: Decoded<S[K]> }> {
  const fields = Object.entries(shape);
  return (value, path) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new DecodeError(path, 'objeto');
    }
    const source = new Map<string, unknown>(Object.entries(value));
    return Object.fromEntries(
      fields.map(([key, decode]) => [key, decode(source.get(key), path ? `${path}.${key}` : key)]),
    ) as { readonly [K in keyof S]: Decoded<S[K]> };
  };
}
