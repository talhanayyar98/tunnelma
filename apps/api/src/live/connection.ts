import type { LiveServerMessage } from '@tunnelma/shared';
import type { WebSocket } from 'ws';

import type { ParticipantDoc, SessionDoc } from '../db';

/** Messages a connection may send in RATE_WINDOW_MS before it is closed: typing makes many. */
const RATE_LIMIT = 600;
const RATE_WINDOW_MS = 10_000;

/** Chat messages per minute; more are dropped. */
const CHAT_LIMIT = 20;

/** One browser's live connection, once its hello is accepted. */
export class Connection {
  readonly ws: WebSocket;
  participant: ParticipantDoc | null = null;
  session: SessionDoc | null = null;
  /** Answered the last ping. */
  alive = true;
  /** Yjs client ids whose cursors this browser sends, removed when it leaves. */
  readonly awarenessIds = new Set<number>();
  /** In the waiting room: the key and when "Start on my own" becomes possible (null: never). */
  waiting: { key: string; size: number; aloneFrom: number | null } | null = null;
  /** The group's room, once grouped. */
  groupId: string | null = null;
  /** Last time this connection updated its session's lastSeenAt. */
  lastTouch = 0;
  #windowStart = 0;
  #inWindow = 0;
  readonly #chatTimes: number[] = [];

  constructor(ws: WebSocket) {
    this.ws = ws;
  }

  get participantId(): string {
    return this.participant?._id ?? '';
  }

  get sessionId(): string {
    return this.session?._id ?? '';
  }

  get open(): boolean {
    return this.ws.readyState === this.ws.OPEN;
  }

  send(message: LiveServerMessage): void {
    if (this.open) this.ws.send(JSON.stringify(message));
  }

  sendBinary(data: Uint8Array): void {
    if (this.open) this.ws.send(data, { binary: true });
  }

  close(code: number, reason: string): void {
    if (this.ws.readyState === this.ws.OPEN || this.ws.readyState === this.ws.CONNECTING) {
      this.ws.close(code, reason);
    }
  }

  /** Counts a message; false once the connection sends too many. */
  allow(now: number): boolean {
    if (now - this.#windowStart >= RATE_WINDOW_MS) {
      this.#windowStart = now;
      this.#inWindow = 0;
    }
    this.#inWindow += 1;
    return this.#inWindow <= RATE_LIMIT;
  }

  /** Counts a chat message; false if the member has sent too many in the last minute. */
  allowChat(now: number): boolean {
    while (this.#chatTimes.length > 0 && now - (this.#chatTimes[0] ?? 0) >= 60_000) {
      this.#chatTimes.shift();
    }
    if (this.#chatTimes.length >= CHAT_LIMIT) return false;
    this.#chatTimes.push(now);
    return true;
  }
}
