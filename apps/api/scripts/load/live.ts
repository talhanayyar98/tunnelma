/**
 * One student's live connection in a group session, as the browser makes it (ADR 0013): a
 * WebSocket to `/api/live` on the web server that says hello, keeps a copy of the shared document
 * in sync and sends a cursor. JSON messages are checked with the shared schemas.
 */
import type {
  LiveClientMessage,
  LiveServerMessage as LiveServerMessageType,
} from '@tunnelma/shared';
import { LIVE_PATH, LiveServerMessage } from '@tunnelma/shared';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import WebSocket from 'ws';
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { readSyncMessage, writeSyncStep1, writeUpdate } from 'y-protocols/sync';
import * as Y from 'yjs';

import { taskTextName } from '../../src/services/groups';
import type { Metrics } from './metrics';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
/** Transaction origin of changes from the server, which are not sent back. */
const REMOTE = Symbol('remote');

function bytesOf(data: WebSocket.RawData): Uint8Array {
  if (Array.isArray(data)) return Buffer.concat(data);
  return data instanceof ArrayBuffer ? new Uint8Array(data) : data;
}

export function liveUrl(baseUrl: string): string {
  const url = new URL(LIVE_PATH, baseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

export interface LiveOptions {
  url: string;
  token: string;
  sessionId: string;
  participantId: string;
  metrics: Metrics;
  onMessage: (message: LiveServerMessageType) => void;
  /** The connection closed; `code` says why. */
  onClose: (code: number) => void;
}

export class LiveClient {
  readonly doc = new Y.Doc();
  readonly #awareness = new Awareness(this.doc);
  readonly #o: LiveOptions;
  #ws: WebSocket | null = null;
  #grouped = false;
  #opened = 0;
  /** Runs waiting for the server's answer: when each was asked for. */
  readonly #runs = new Map<string, number>();

  constructor(options: LiveOptions) {
    this.#o = options;
    this.#awareness.setLocalState({ participantId: options.participantId, cursor: null });
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE || !this.#grouped) return;
      this.#binary(MESSAGE_SYNC, (encoder) => {
        writeUpdate(encoder, update);
      });
      options.metrics.count('live: document updates sent');
    });
  }

  connect(): Promise<void> {
    const ws = new WebSocket(this.#o.url);
    ws.binaryType = 'nodebuffer';
    this.#ws = ws;
    this.#opened = performance.now();
    return new Promise((resolve, reject) => {
      ws.once('open', () => {
        this.#o.metrics.time('WS /api/live (open)', performance.now() - this.#opened);
        ws.send(
          JSON.stringify({ type: 'hello', token: this.#o.token, sessionId: this.#o.sessionId }),
        );
        resolve();
      });
      // Before opening, an error fails the connection; after it, the close that follows counts.
      ws.on('error', (error) => {
        if (ws.readyState === WebSocket.CONNECTING) {
          this.#o.metrics.error('WS /api/live (open)', error.message);
        }
        reject(error);
      });
      ws.on('message', (data, isBinary) => {
        if (isBinary) this.#onBinary(new Uint8Array(bytesOf(data)));
        else this.#onText(new TextDecoder().decode(bytesOf(data)));
      });
      ws.on('close', (code) => {
        this.#grouped = false;
        if (this.#ws === ws) this.#ws = null;
        this.#o.onClose(code);
      });
    });
  }

  close(): void {
    const ws = this.#ws;
    this.#ws = null;
    this.#grouped = false;
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(1000);
    this.#awareness.destroy();
  }

  get open(): boolean {
    return this.#ws?.readyState === WebSocket.OPEN;
  }

  send(message: LiveClientMessage): boolean {
    if (!this.open || !this.#ws) return false;
    if (message.type === 'run.request') this.#runs.set(message.runId, performance.now());
    this.#ws.send(JSON.stringify(message));
    this.#o.metrics.count(`live: ${message.type} sent`);
    return true;
  }

  text(taskId: string): Y.Text {
    return this.doc.getText(taskTextName(taskId));
  }

  /** Moves this member's cursor, which the server passes on to the others. */
  cursor(taskId: string, index: number): void {
    this.#awareness.setLocalStateField('cursor', { taskId, anchor: index, head: index });
    if (!this.#grouped) return;
    this.#binary(MESSAGE_AWARENESS, (encoder) => {
      encoding.writeVarUint8Array(
        encoder,
        encodeAwarenessUpdate(this.#awareness, [this.doc.clientID]),
      );
    });
    this.#o.metrics.count('live: cursor updates sent');
  }

  #onText(raw: string): void {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      json = null;
    }
    const parsed = LiveServerMessage.safeParse(json);
    if (!parsed.success) {
      this.#o.metrics.count('live: messages that did not match');
      return;
    }
    const message = parsed.data;
    this.#o.metrics.count(`live: ${message.type} received`);
    if (message.type === 'group') {
      this.#grouped = true;
      // Ask for the document, as the browser does on every (re)connection.
      this.#binary(MESSAGE_SYNC, (encoder) => {
        writeSyncStep1(encoder, this.doc);
      });
      this.#binary(MESSAGE_AWARENESS, (encoder) => {
        encoding.writeVarUint8Array(
          encoder,
          encodeAwarenessUpdate(this.#awareness, [this.doc.clientID]),
        );
      });
    }
    if (message.type === 'run.allowed' || message.type === 'prompt') {
      const runId = message.type === 'run.allowed' ? message.runId : message.prompt.runId;
      const asked = runId === null ? undefined : this.#runs.get(runId);
      if (runId !== null && asked !== undefined) {
        this.#runs.delete(runId);
        this.#o.metrics.time('WS run.request → answer', performance.now() - asked);
      }
    }
    this.#o.onMessage(message);
  }

  #onBinary(data: Uint8Array): void {
    const decoder = new decoding.Decoder(data);
    const kind = decoding.readVarUint(decoder);
    if (kind === MESSAGE_SYNC) {
      const encoder = new encoding.Encoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      readSyncMessage(decoder, encoder, this.doc, REMOTE);
      if (encoding.length(encoder) > 1) this.#ws?.send(encoding.toUint8Array(encoder));
      this.#o.metrics.count('live: document messages received');
    } else if (kind === MESSAGE_AWARENESS) {
      applyAwarenessUpdate(this.#awareness, decoding.readVarUint8Array(decoder), REMOTE);
      this.#o.metrics.count('live: cursor messages received');
    }
  }

  #binary(kind: number, write: (encoder: encoding.Encoder) => void): void {
    if (!this.open || !this.#ws) return;
    const encoder = new encoding.Encoder();
    encoding.writeVarUint(encoder, kind);
    write(encoder);
    this.#ws.send(encoding.toUint8Array(encoder));
  }
}
