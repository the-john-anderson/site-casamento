import { HttpErrorResponse } from '@angular/common/http';

import { array, boolean, DecodeError, integer, object, string } from './decode';

const SERVER_SLUGS = [
  'validation',
  'unknown-item',
  'message-rejected',
  'immortal-needs-message',
  'privacy-outdated',
  'total-changed',
  'below-floor',
  'above-limit',
  'installments-invalid',
  'idempotency-key-missing',
  'idempotency-conflict',
  'order-pending',
  'payment-declined',
  'payment-unavailable',
  'rate-limited',
  'payload-too-large',
  'not-found',
  'method-not-allowed',
  'unauthorized',
  'forbidden',
  'internal',
] as const;

/**
 * `network`: sem resposta (offline ou tempo esgotado). Em `createOrder` o resultado é ambíguo:
 * repita com a mesma Idempotency-Key. `contract`: resposta fora do contrato. `unknown`: o resto.
 */
export type ApiErrorKind = (typeof SERVER_SLUGS)[number] | 'network' | 'contract' | 'unknown';

export interface FieldError {
  readonly field: string;
  readonly message: string;
}

interface ApiErrorDetails {
  readonly status?: number;
  readonly requestId?: string | null;
  readonly fieldErrors?: readonly FieldError[];
  readonly retryAfterSeconds?: number | null;
  readonly notCharged?: boolean;
}

const TYPE_PREFIX = 'urn:pokemart:error:';
const FALLBACK_MESSAGE = 'Algo deu errado por aqui. Tente de novo em instantes.';
const NETWORK_MESSAGE = 'Sem resposta do servidor. Confira sua conexão e tente de novo.';

const problemDecoder = object({
  type: string,
  title: string,
  status: integer(400, 599),
  detail: string,
});
const fieldErrorsDecoder = object({ errors: array(object({ field: string, message: string })) });
const requestIdDecoder = object({ request_id: string });
const notChargedDecoder = object({ not_charged: boolean });

/** Erro de API pronto para a UI: `message` está em pt-BR e pode ir direto para a tela. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly status: number;
  readonly requestId: string | null;
  readonly fieldErrors: readonly FieldError[];
  readonly retryAfterSeconds: number | null;
  /**
   * O servidor tem certeza de que nem este envio nem o pedido desta Idempotency-Key cobraram.
   * `false` é "não se sabe", nunca "foi cobrado".
   */
  readonly notCharged: boolean;

  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    details: ApiErrorDetails = {},
  ) {
    super(message);
    this.status = details.status ?? 0;
    this.requestId = details.requestId ?? null;
    this.fieldErrors = details.fieldErrors ?? [];
    this.retryAfterSeconds = details.retryAfterSeconds ?? null;
    this.notCharged = details.notCharged ?? false;
  }

  /** Mensagem do servidor para um campo do corpo, como `payer.cpf`. */
  fieldMessage(field: string): string | null {
    return this.fieldErrors.find((error) => error.field === field)?.message ?? null;
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (error instanceof DecodeError) {
    return new ApiError('contract', FALLBACK_MESSAGE);
  }
  if (!(error instanceof HttpErrorResponse)) {
    return new ApiError('unknown', FALLBACK_MESSAGE);
  }
  if (error.status === 0) {
    return new ApiError('network', NETWORK_MESSAGE);
  }

  const body = parseBody(error.error);
  const problem = attempt(() => problemDecoder(body, ''));
  const kind = SERVER_SLUGS.find((slug) => problem?.type === TYPE_PREFIX + slug) ?? 'unknown';
  return new ApiError(kind, problem?.detail ?? FALLBACK_MESSAGE, {
    status: error.status,
    requestId:
      error.headers.get('X-Request-ID') ??
      attempt(() => requestIdDecoder(body, ''))?.request_id ??
      null,
    fieldErrors: attempt(() => fieldErrorsDecoder(body, ''))?.errors ?? [],
    retryAfterSeconds: parseRetryAfter(error.headers.get('Retry-After')),
    notCharged:
      problem !== null && attempt(() => notChargedDecoder(body, ''))?.not_charged === true,
  });
}

/** O HttpClient entrega o corpo de erro como texto quando não consegue lê-lo como JSON. */
function parseBody(body: unknown): unknown {
  return typeof body === 'string' ? attempt(() => JSON.parse(body) as unknown) : body;
}

function parseRetryAfter(value: string | null): number | null {
  return value !== null && /^\d{1,5}$/.test(value) ? Number(value) : null;
}

function attempt<T>(run: () => T): T | null {
  try {
    return run();
  } catch (error) {
    if (error instanceof DecodeError || error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}
