/**
 * The browser's end of the live connection (ADR 0013): a WebSocket to the same-origin
 * `/api/live` that says hello first, checks every message from the server, and reconnects with
 * growing waits when the connection drops. Close codes the server uses to say no stay final.
 */
import type { LiveClientMessage } from '@tunnelma/shared';
import { LIVE_PATH, LiveServerMessage, shouldReconnect } from '@tunnelma/shared';

export type SocketStatus = 'connecting' | 'open' | 'closed';

export interface LiveSocketOptions {
  hello: { token: string; sessionId: string };
  onMessage: (message: LiveServerMessage) => void;
  onBinary: (data: Uint8Array) => void;
  /** `code`: why it closed, for 'closed' (final) and for 'connecting' after a drop. */
  onStatus: (status: SocketStatus, code?: number) => void;
  /** The address; by default `/api/live` on this page's host. */
  url?: string;
  /** For tests. */
  WebSocket?: new (url: string) => WebSocket;
  random?: () => number;
}

/** Waits before reconnecting: 0.5 s, doubling up to 10 s, each with up to 50 % more at random. */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(10_000, 500 * 2 ** Math.min(attempt, 5));
  return Math.round(base * (1 + random() / 2));
}

export function liveUrl(location: Pick<Location, 'protocol' | 'host'>): string {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${LIVE_PATH}`;
}

export class LiveSocket {
  readonly #o: LiveSocketOptions;
  #ws: WebSocket | null = null;
  #status: SocketStatus = 'closed';
  #attempt = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #stopped = true;

  constructor(options: LiveSocketOptions) {
    this.#o = options;
  }

  get status(): SocketStatus {
    return this.#status;
  }

  start(): void {
    if (!this.#stopped) return;
    this.#stopped = false;
    this.#attempt = 0;
    this.#connect();
  }

  /** Closes for good (until start is called again). */
  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
    const ws = this.#ws;
    this.#ws = null;
    if (ws && ws.readyState <= 1) ws.close(1000);
    this.#set('closed');
  }

  /** Sends a message if the connection is open; returns false if it is not. */
  send(message: LiveClientMessage): boolean {
    if (this.#status !== 'open' || !this.#ws) return false;
    this.#ws.send(JSON.stringify(message));
    return true;
  }

  sendBinary(data: Uint8Array): boolean {
    if (this.#status !== 'open' || !this.#ws) return false;
    // A copy on a plain ArrayBuffer: what WebSocket.send accepts.
    this.#ws.send(new Uint8Array(data));
    return true;
  }

  #connect(code?: number): void {
    this.#set('connecting', code);
    const Socket = this.#o.WebSocket ?? WebSocket;
    const ws = new Socket(this.#o.url ?? liveUrl(window.location));
    ws.binaryType = 'arraybuffer';
    this.#ws = ws;
    ws.onopen = () => {
      if (this.#ws !== ws) return;
      ws.send(JSON.stringify({ type: 'hello', ...this.#o.hello }));
      this.#set('open');
    };
    ws.onmessage = (event: MessageEvent<unknown>) => {
      if (this.#ws !== ws) return;
      // A message means the server took the hello: the next drop starts the waits afresh.
      this.#attempt = 0;
      if (event.data instanceof ArrayBuffer) {
        this.#o.onBinary(new Uint8Array(event.data));
        return;
      }
      if (typeof event.data !== 'string') return;
      const parsed = LiveServerMessage.safeParse(safeJson(event.data));
      if (parsed.success) this.#o.onMessage(parsed.data);
      else console.warn('[live] a message from the server did not match', parsed.error.issues);
    };
    ws.onclose = (event: CloseEvent) => {
      if (this.#ws !== ws) return;
      this.#ws = null;
      if (this.#stopped) return;
      if (!shouldReconnect(event.code)) {
        this.#stopped = true;
        this.#set('closed', event.code);
        return;
      }
      this.#set('connecting', event.code);
      const delay = reconnectDelay(this.#attempt, this.#o.random);
      this.#attempt += 1;
      this.#timer = setTimeout(() => {
        if (!this.#stopped) this.#connect(event.code);
      }, delay);
    };
  }

  #set(status: SocketStatus, code?: number): void {
    if (status === this.#status && code === undefined) return;
    this.#status = status;
    this.#o.onStatus(status, code);
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
