import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  type DestroyRef,
  inject,
  InjectionToken,
  PLATFORM_ID,
  Service,
  type Signal,
  signal,
} from '@angular/core';

import { ApiClient } from './api-client';
import { type ApiError, toApiError } from './api-error';
import { isFinalStatus, orderStatusDecoder, type OrderStatus, type OrderView } from './models';

export type EventSourceFactory = (url: string) => EventSource | null;

export const EVENT_SOURCE_FACTORY = new InjectionToken<EventSourceFactory>('EVENT_SOURCE_FACTORY', {
  factory: () => (url) => (typeof EventSource === 'undefined' ? null : new EventSource(url)),
});

export const POLL_INTERVAL_MS = 3000;
/** O servidor manda o status assim que conecta. Silêncio além disso é proxy segurando o stream. */
export const FIRST_EVENT_TIMEOUT_MS = 8000;

/** `live`: SSE. `polling`: consulta a cada 3 s. `closed`: estado final, erro definitivo ou `stop()`. */
export type WatchMode = 'connecting' | 'live' | 'polling' | 'closed';

export interface OrderWatch {
  /** Último pedido recebido; `null` até a primeira resposta. */
  readonly order: Signal<OrderView | null>;
  readonly mode: Signal<WatchMode>;
  /** Último erro. Com `mode() !== 'closed'` é passageiro e o acompanhamento continua. */
  readonly error: Signal<ApiError | null>;
  /** Consulta agora, sem esperar o próximo ciclo. */
  refresh(): Promise<void>;
  stop(): void;
}

/**
 * Acompanha um pedido por SSE e cai para polling se o stream falhar.
 * O SSE traz só o status: o pedido completo vem sempre de `GET /api/orders/{id}`. Por isso um Pix
 * pendente sem código continua sendo consultado mesmo com o stream no ar.
 */
@Service()
export class OrderWatcher {
  private readonly api = inject(ApiClient);
  private readonly createEventSource = inject(EVENT_SOURCE_FACTORY);
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Para sozinho quando `destroyRef` for destruído. */
  watch(orderId: string, destroyRef: DestroyRef): OrderWatch {
    const watch = new ActiveWatch(orderId, this.api, this.createEventSource, this.document);
    if (this.isBrowser) {
      watch.start();
    }
    destroyRef.onDestroy(() => {
      watch.stop();
    });
    return watch;
  }
}

class ActiveWatch implements OrderWatch {
  private readonly orderState = signal<OrderView | null>(null);
  private readonly modeState = signal<WatchMode>('connecting');
  private readonly errorState = signal<ApiError | null>(null);
  readonly order = this.orderState.asReadonly();
  readonly mode = this.modeState.asReadonly();
  readonly error = this.errorState.asReadonly();

  private source: EventSource | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;

  constructor(
    private readonly orderId: string,
    private readonly api: ApiClient,
    private readonly createEventSource: EventSourceFactory,
    private readonly document: Document,
  ) {}

  start(): void {
    this.document.addEventListener('visibilitychange', this.onVisibilityChange);
    void this.refresh().then(() => {
      if (this.modeState() === 'connecting') {
        this.openStream();
      }
    });
  }

  refresh(): Promise<void> {
    this.inFlight ??= this.fetchOrder().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  stop(): void {
    this.modeState.set('closed');
    this.closeStream();
    this.clearTimer();
    this.document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  /** O convidado volta do app do banco: o celular pode ter derrubado o stream em silêncio. */
  private readonly onVisibilityChange = (): void => {
    if (this.document.visibilityState === 'visible') {
      void this.refresh();
    }
  };

  private async fetchOrder(): Promise<void> {
    try {
      const order = await this.api.getOrder(this.orderId);
      if (this.isStopped()) {
        return;
      }
      this.orderState.set(order);
      this.errorState.set(null);
      if (isFinalStatus(order.status)) {
        this.stop();
      }
    } catch (cause) {
      if (this.isStopped()) {
        return;
      }
      const error = toApiError(cause);
      this.errorState.set(error);
      if (error.kind === 'not-found' || error.kind === 'contract') {
        this.stop();
      }
    }
  }

  private openStream(): void {
    const source = this.createEventSource(`/api/orders/${encodeURIComponent(this.orderId)}/events`);
    if (!source) {
      this.startPolling();
      return;
    }
    this.source = source;
    this.setTimer(() => {
      this.closeStream();
      this.startPolling();
    }, FIRST_EVENT_TIMEOUT_MS);
    source.addEventListener('status', (event: MessageEvent<unknown>) => {
      if (this.source !== source) {
        return;
      }
      this.clearTimer();
      this.modeState.set('live');
      const status = readStatus(event.data);
      if (status !== null && status !== this.orderState()?.status) {
        void this.refreshAfterEvent(status);
      } else if (this.needsMoreThanStatus()) {
        this.schedulePoll();
      }
    });
    source.addEventListener('error', () => {
      if (this.source === source) {
        this.closeStream();
        this.startPolling();
      }
    });
  }

  /** Uma consulta já em voo pode ter saído antes da mudança: espera e consulta de novo. */
  private async refreshAfterEvent(status: OrderStatus): Promise<void> {
    await this.inFlight;
    if (!this.isStopped() && this.orderState()?.status !== status) {
      await this.refresh();
    }
    // O servidor encerra o stream no estado final; se a consulta falhou, o polling termina o serviço.
    if (!this.isStopped() && isFinalStatus(status)) {
      this.closeStream();
      this.startPolling();
    } else if (this.needsMoreThanStatus()) {
      this.schedulePoll();
    }
  }

  private startPolling(): void {
    if (this.isStopped()) {
      return;
    }
    this.modeState.set('polling');
    this.schedulePoll();
  }

  private schedulePoll(): void {
    const waitSeconds = this.errorState()?.retryAfterSeconds ?? 0;
    this.setTimer(
      () => {
        void this.refresh().then(() => {
          if (this.modeState() === 'polling' || this.needsMoreThanStatus()) {
            this.schedulePoll();
          }
        });
      },
      Math.max(POLL_INTERVAL_MS, waitSeconds * 1000),
    );
  }

  /**
   * O SSE só traz o status. O pedido, se nenhuma consulta deu certo ainda, e o código do Pix que
   * faltou na criação só vêm da consulta.
   */
  private needsMoreThanStatus(): boolean {
    if (this.isStopped()) {
      return false;
    }
    const order = this.orderState();
    return (
      order === null || (order.status === 'pending' && order.method === 'pix' && order.pix === null)
    );
  }

  private setTimer(run: () => void, delayMs: number): void {
    this.clearTimer();
    this.timer = setTimeout(run, delayMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private closeStream(): void {
    this.source?.close();
    this.source = null;
  }

  private isStopped(): boolean {
    return this.modeState() === 'closed';
  }
}

function readStatus(data: unknown): OrderStatus | null {
  try {
    return orderStatusDecoder(typeof data === 'string' ? JSON.parse(data) : data, '').status;
  } catch {
    return null;
  }
}
