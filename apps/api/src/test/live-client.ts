/** A browser stand-in for the live connection in tests: JSON messages and a synced Yjs document. */
import type { LiveClientMessage, LiveServerMessage } from '@tunnelma/shared';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { readSyncMessage, writeSyncStep1, writeUpdate } from 'y-protocols/sync';
import WebSocket from 'ws';
import * as Y from 'yjs';

const REMOTE = 'remote';

export class TestLiveClient {
  readonly doc = new Y.Doc();
  readonly messages: LiveServerMessage[] = [];
  readonly closed: Promise<{ code: number; reason: string }>;
  readonly #ws: WebSocket;
  readonly #waiters = new Set<() => void>();

  private constructor(ws: WebSocket) {
    this.#ws = ws;
    this.closed = new Promise((resolve) => {
      ws.on('close', (code, reason) => {
        resolve({ code, reason: reason.toString() });
        this.#notify();
      });
    });
    ws.on('message', (data, isBinary) => {
      const bytes = new Uint8Array(data as Buffer);
      if (isBinary) this.#binary(bytes);
      else {
        const message = JSON.parse(Buffer.from(bytes).toString('utf8')) as LiveServerMessage;
        this.messages.push(message);
        // Once grouped, ask for the document.
        if (message.type === 'group') this.#sendSyncStep1();
      }
      this.#notify();
    });
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      const encoder = new encoding.Encoder();
      encoding.writeVarUint(encoder, 0);
      writeUpdate(encoder, update);
      this.#sendBytes(encoding.toUint8Array(encoder));
    });
  }

  /** Connects and, unless `hello` is false, says hello with a participant token and session. */
  static async connect(
    url: string,
    hello: { token: string; sessionId: string } | null,
  ): Promise<TestLiveClient> {
    const ws = new WebSocket(url);
    const client = new TestLiveClient(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => {
        resolve();
      });
      ws.once('error', reject);
    });
    if (hello) client.send({ type: 'hello', ...hello });
    return client;
  }

  send(message: LiveClientMessage): void {
    this.#ws.send(JSON.stringify(message));
  }

  sendRaw(data: string | Uint8Array): void {
    this.#ws.send(data);
  }

  text(taskId: string): Y.Text {
    return this.doc.getText(`task:${taskId}`);
  }

  /** Waits until a message of the type arrives (or has arrived after `from`). */
  async next<T extends LiveServerMessage['type']>(
    type: T,
    from = 0,
  ): Promise<Extract<LiveServerMessage, { type: T }>> {
    let found: LiveServerMessage | undefined;
    await this.until(() => {
      found = this.messages.slice(from).find((m) => m.type === type);
      return found !== undefined;
    }, `a ${type} message`);
    return found as Extract<LiveServerMessage, { type: T }>;
  }

  /** Waits until the condition holds, checking after every message. */
  until(check: () => boolean, what: string, timeoutMs = 5_000): Promise<void> {
    if (check()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiters.delete(waiter);
        reject(new Error(`Timed out waiting for ${what}.`));
      }, timeoutMs);
      const waiter = (): void => {
        if (!check()) return;
        clearTimeout(timer);
        this.#waiters.delete(waiter);
        resolve();
      };
      this.#waiters.add(waiter);
    });
  }

  close(): Promise<{ code: number; reason: string }> {
    this.#ws.close();
    return this.closed;
  }

  #notify(): void {
    for (const waiter of [...this.#waiters]) waiter();
  }

  #sendBytes(bytes: Uint8Array): void {
    if (this.#ws.readyState === WebSocket.OPEN) this.#ws.send(bytes);
  }

  #sendSyncStep1(): void {
    const encoder = new encoding.Encoder();
    encoding.writeVarUint(encoder, 0);
    writeSyncStep1(encoder, this.doc);
    this.#sendBytes(encoding.toUint8Array(encoder));
  }

  #binary(bytes: Uint8Array): void {
    const decoder = new decoding.Decoder(bytes);
    if (decoding.readVarUint(decoder) !== 0) return; // cursors are not needed here
    const encoder = new encoding.Encoder();
    encoding.writeVarUint(encoder, 0);
    readSyncMessage(decoder, encoder, this.doc, REMOTE);
    if (encoding.length(encoder) > 1) this.#sendBytes(encoding.toUint8Array(encoder));
  }
}
