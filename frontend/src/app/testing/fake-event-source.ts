/** EventSource controlado pelo teste. */
export class FakeEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  readonly withCredentials = false;
  readyState = 0;
  onopen = null;
  onmessage = null;
  onerror = null;

  constructor(readonly url: string) {
    super();
  }

  emitStatus(status: string): void {
    this.dispatchEvent(new MessageEvent('status', { data: JSON.stringify({ status }) }));
  }

  emitRaw(data: string): void {
    this.dispatchEvent(new MessageEvent('status', { data }));
  }

  fail(): void {
    this.dispatchEvent(new Event('error'));
  }

  close(): void {
    this.readyState = this.CLOSED;
  }
}
