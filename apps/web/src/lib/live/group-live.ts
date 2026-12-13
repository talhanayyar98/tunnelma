/**
 * A group session in the browser: the live connection, the shared Yjs document and its sync,
 * the cursors of the others, and the group's state for the page (waiting, grouped, members,
 * chat). Kept outside React; the page reads it with useSyncExternalStore.
 */
import type {
  ChatLine,
  LiveClientMessage,
  LiveGroup,
  LiveMember,
  LivePrompt,
  LiveServerMessage,
  MemberLabel,
  SharedRun,
} from '@tunnelma/shared';
import { CHAT_MESSAGE_LIMIT, LIVE_CLOSE, newId } from '@tunnelma/shared';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import {
  messageYjsSyncStep2,
  readSyncMessage,
  writeSyncStep1,
  writeUpdate,
} from 'y-protocols/sync';
import * as Y from 'yjs';

import type { LiveSocketOptions, SocketStatus } from './socket';
import { LiveSocket } from './socket';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
/** Changes that came from the server carry this origin, so they are not sent back. */
const REMOTE = 'remote';
/** How long a run waits for the server's go-ahead. */
const RUN_REQUEST_TIMEOUT_MS = 10_000;
/** A chat message the server has not confirmed in this time is shown as not sent. */
export const CHAT_CONFIRM_MS = 10_000;

export type LivePhase =
  | { kind: 'connecting' }
  | {
      kind: 'waiting';
      waiting: number;
      size: number;
      /** When this member started waiting, and when they may start alone (ms, this browser's clock). */
      since: number;
      aloneFrom: number | null;
    }
  | { kind: 'grouped'; group: LiveGroup }
  | { kind: 'alone' }
  /** The server closed the connection for good; `code` says why (LIVE_CLOSE). */
  | { kind: 'ended'; code: number };

/** A chat message this member sent that the server has not confirmed yet. */
export interface PendingChat {
  messageId: string;
  taskId: string;
  text: string;
  /** When it was sent (ms, this browser's clock). */
  sentAt: number;
  /** No confirmation in time: the member may send it again. */
  failed: boolean;
}

export interface LiveState {
  phase: LivePhase;
  /** The connection is open now. */
  online: boolean;
  /** The shared document has arrived at least once. */
  synced: boolean;
  /** The group's chat, as the server stored it. */
  chat: readonly ChatLine[];
  /** This member's messages on their way. */
  pending: readonly PendingChat[];
}

/**
 * The server's answer to a run request: the run may start at this version of the shared code,
 * or the group is asked to explain first and the run waits for "Run now".
 */
/** Prompts kept for the first listener, at most. */
const UNHEARD_KEPT = 20;

export type RunAnswer =
  { kind: 'allowed'; docVersion: number } | { kind: 'prompt'; prompt: LivePrompt };

/** What the study controller hears from the group. */
export interface GroupListener {
  /** The group (again) after connecting: its task, solved tasks and members. */
  group?: (group: LiveGroup) => void;
  /** A member moved the group to another task. */
  task?: (position: number, by: string) => void;
  /** Another member's run finished. */
  run?: (by: string, run: SharedRun, solved: boolean) => void;
  /** A collaboration prompt for the group. */
  prompt?: (prompt: LivePrompt) => void;
}

/** Another member's cursor, as offsets into a task's code. */
export interface RemoteCursor {
  participantId: string;
  label: MemberLabel;
  anchor: number;
  head: number;
}

interface CursorState {
  participantId: string;
  cursor: { taskId: string; anchor: unknown; head: unknown } | null;
}

export interface GroupLiveOptions {
  token: string;
  sessionId: string;
  participantId: string;
  /** For tests: the socket's options (WebSocket, url, random). */
  socket?: Pick<LiveSocketOptions, 'WebSocket' | 'url' | 'random'>;
}

export class GroupLive {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  readonly participantId: string;
  readonly #socket: LiveSocket;
  readonly #listeners = new Set<() => void>();
  readonly #groupListeners = new Set<GroupListener>();
  /**
   * Prompts that came before anyone listened for them, such as the roles given as the group forms,
   * which arrive before the task view is on screen.
   */
  #unheard: LivePrompt[] = [];
  readonly #cursorListeners = new Set<() => void>();
  readonly #runs = new Map<
    string,
    { resolve: (answer: RunAnswer | null) => void; timer: ReturnType<typeof setTimeout> }
  >();
  readonly #chatTimers = new Map<string, ReturnType<typeof setTimeout>>();
  #state: LiveState = {
    phase: { kind: 'connecting' },
    online: false,
    synced: false,
    chat: [],
    pending: [],
  };
  #releaseTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: GroupLiveOptions) {
    this.participantId = options.participantId;
    this.#socket = new LiveSocket({
      ...options.socket,
      hello: { token: options.token, sessionId: options.sessionId },
      onMessage: (message) => {
        this.#message(message);
      },
      onBinary: (data) => {
        this.#binary(data);
      },
      onStatus: (status, code) => {
        this.#status(status, code);
      },
    });
    this.awareness.setLocalState({ participantId: this.participantId, cursor: null });
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE || this.#state.phase.kind !== 'grouped') return;
      this.#sendBinary(MESSAGE_SYNC, (encoder) => {
        writeUpdate(encoder, update);
      });
    });
    this.awareness.on(
      'update',
      (change: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        if (origin === REMOTE) return;
        const ids = [...change.added, ...change.updated, ...change.removed];
        if (ids.includes(this.doc.clientID)) this.#sendAwareness();
      },
    );
    this.awareness.on('change', () => {
      for (const listener of this.#cursorListeners) listener();
    });
  }

  // --- For React (useSyncExternalStore) ---

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getState = (): LiveState => this.#state;

  get group(): LiveGroup | null {
    return this.#state.phase.kind === 'grouped' ? this.#state.phase.group : null;
  }

  // --- Lifecycle ---

  start(): void {
    clearTimeout(this.#releaseTimer);
    this.#socket.start();
  }

  stop(): void {
    this.#socket.stop();
  }

  /**
   * The page let go: closes the connection, and frees the document unless the page starts it
   * again at once (React runs effects twice in development).
   */
  release(): void {
    this.stop();
    clearTimeout(this.#releaseTimer);
    this.#releaseTimer = setTimeout(() => {
      this.destroy();
    }, 0);
  }

  /** At the end: closes the connection and lets go of the document. */
  destroy(): void {
    this.stop();
    for (const timer of this.#chatTimers.values()) clearTimeout(timer);
    this.#chatTimers.clear();
    this.awareness.destroy();
    this.doc.destroy();
  }

  listen(listener: GroupListener): () => void {
    this.#groupListeners.add(listener);
    if (listener.prompt) {
      const unheard = this.#unheard;
      this.#unheard = [];
      for (const prompt of unheard) listener.prompt(prompt);
    }
    return () => this.#groupListeners.delete(listener);
  }

  // --- What the member does ---

  /** "Start on my own", once the wait limit has passed. */
  startAlone(): void {
    this.#send({ type: 'alone' });
  }

  /**
   * Sends a chat message; it shows as pending until the server confirms it. False if the text is
   * empty or too long, or the connection is down (the page then keeps the text).
   */
  sendChat(taskId: string, text: string): boolean {
    const trimmed = text.trim();
    if (trimmed.length === 0 || trimmed.length > CHAT_MESSAGE_LIMIT) return false;
    const messageId = newId();
    if (!this.#send({ type: 'chat.send', messageId, taskId, text: trimmed })) return false;
    const line: PendingChat = {
      messageId,
      taskId,
      text: trimmed,
      sentAt: Date.now(),
      failed: false,
    };
    this.#set({ pending: [...this.#state.pending, line] });
    this.#awaitChat(messageId);
    return true;
  }

  /** Sends a message that was not confirmed again, with its id, so it is never stored twice. */
  resendChat(messageId: string): boolean {
    const line = this.#state.pending.find((l) => l.messageId === messageId);
    if (!line) return false;
    const sent = this.#send({
      type: 'chat.send',
      messageId,
      taskId: line.taskId,
      text: line.text,
    });
    if (!sent) return false;
    this.#set({
      pending: this.#state.pending.map((l) =>
        l.messageId === messageId ? { ...l, failed: false } : l,
      ),
    });
    this.#awaitChat(messageId);
    return true;
  }

  /** Forgets a message that was not confirmed. */
  discardChat(messageId: string): void {
    clearTimeout(this.#chatTimers.get(messageId));
    this.#chatTimers.delete(messageId);
    this.#set({ pending: this.#state.pending.filter((l) => l.messageId !== messageId) });
  }

  /**
   * Asks the server whether a run may start (`confirmed`: after "Run now"). Resolves with the
   * answer, or null if there is no connection or no answer in time.
   */
  requestRun(runId: string, taskId: string, confirmed = false): Promise<RunAnswer | null> {
    return new Promise((resolve) => {
      if (!this.#send({ type: 'run.request', runId, taskId, confirmed })) {
        resolve(null);
        return;
      }
      const timer = setTimeout(() => {
        this.#settleRun(runId, null);
      }, RUN_REQUEST_TIMEOUT_MS);
      this.#runs.set(runId, { resolve, timer });
    });
  }

  shareRun(run: SharedRun): void {
    this.#send({ type: 'run.result', run });
  }

  /** Moves the whole group to another task. False if the connection is down. */
  goto(position: number): boolean {
    return this.#send({ type: 'task.goto', position });
  }

  // --- The shared document ---

  text(taskId: string): Y.Text {
    return this.doc.getText(`task:${taskId}`);
  }

  /** A task's shared code now. */
  readonly code = (taskId: string): string => this.text(taskId).toJSON();

  labelOf(participantId: string): MemberLabel | null {
    return this.group?.members.find((m) => m.participantId === participantId)?.label ?? null;
  }

  members(): readonly LiveMember[] {
    return this.group?.members ?? [];
  }

  /** Shares where this member's cursor is (offsets into the task's code), or that it is nowhere. */
  setCursor(taskId: string | null, anchor = 0, head = anchor): void {
    const text = taskId === null ? null : this.text(taskId);
    const cursor =
      taskId !== null && text
        ? {
            taskId,
            anchor: toJson(Y.createRelativePositionFromTypeIndex(text, anchor)),
            head: toJson(Y.createRelativePositionFromTypeIndex(text, head)),
          }
        : null;
    // Relative positions stay put when others type before them: send only real moves.
    const current = (this.awareness.getLocalState() as Partial<CursorState> | null)?.cursor ?? null;
    if (JSON.stringify(current) === JSON.stringify(cursor)) return;
    this.awareness.setLocalStateField('cursor', cursor);
  }

  /** The other members' cursors in a task. */
  cursors(taskId: string): RemoteCursor[] {
    const found: RemoteCursor[] = [];
    for (const [clientId, raw] of this.awareness.getStates()) {
      if (clientId === this.doc.clientID) continue;
      const state = raw as Partial<CursorState>;
      const cursor = state.cursor;
      const label = state.participantId ? this.labelOf(state.participantId) : null;
      if (cursor?.taskId !== taskId || !label || !state.participantId) continue;
      if (state.participantId === this.participantId) continue;
      const at = (json: unknown): number | null =>
        Y.createAbsolutePositionFromRelativePosition(
          Y.createRelativePositionFromJSON(json),
          this.doc,
        )?.index ?? null;
      const anchor = at(cursor.anchor);
      const head = at(cursor.head);
      if (anchor === null || head === null) continue;
      found.push({ participantId: state.participantId, label, anchor, head });
    }
    return found;
  }

  onCursors(listener: () => void): () => void {
    this.#cursorListeners.add(listener);
    return () => this.#cursorListeners.delete(listener);
  }

  // --- Internals ---

  #message(message: LiveServerMessage): void {
    switch (message.type) {
      case 'waiting': {
        // The server's times, moved onto this browser's clock.
        const skew = Date.now() - Date.parse(message.now);
        this.#set({
          phase: {
            kind: 'waiting',
            waiting: message.waiting,
            size: message.size,
            since: Date.parse(message.since) + skew,
            aloneFrom: message.aloneFrom === null ? null : Date.parse(message.aloneFrom) + skew,
          },
        });
        return;
      }
      case 'alone':
        this.#socket.stop();
        this.#set({ phase: { kind: 'alone' } });
        return;
      case 'group':
        this.#set({ phase: { kind: 'grouped', group: message.group } });
        // Ask for the document (again) and show where this member's cursor is.
        this.#sendBinary(MESSAGE_SYNC, (encoder) => {
          writeSyncStep1(encoder, this.doc);
        });
        this.#sendAwareness();
        for (const l of this.#groupListeners) l.group?.(message.group);
        return;
      case 'members': {
        const group = this.group;
        if (!group) return;
        this.#set({
          phase: {
            kind: 'grouped',
            group: { ...group, members: message.members, driverId: message.driverId },
          },
        });
        for (const listener of this.#cursorListeners) listener();
        return;
      }
      case 'chat': {
        const known = new Set(this.#state.chat.map((l) => l.messageId));
        const fresh = message.lines.filter((l) => !known.has(l.messageId));
        if (fresh.length === 0) return;
        const confirmed = new Set(fresh.map((l) => l.messageId));
        for (const id of confirmed) {
          clearTimeout(this.#chatTimers.get(id));
          this.#chatTimers.delete(id);
        }
        this.#set({
          chat: [...this.#state.chat, ...fresh],
          pending: this.#state.pending.filter((l) => !confirmed.has(l.messageId)),
        });
        return;
      }
      case 'run.allowed':
        this.#settleRun(message.runId, { kind: 'allowed', docVersion: message.docVersion });
        return;
      case 'run.result': {
        const group = this.group;
        if (group && message.solved && !group.solved.includes(message.run.taskId)) {
          this.#set({
            phase: {
              kind: 'grouped',
              group: { ...group, solved: [...group.solved, message.run.taskId] },
            },
          });
        }
        for (const l of this.#groupListeners) l.run?.(message.by, message.run, message.solved);
        return;
      }
      case 'task': {
        const group = this.group;
        if (group) {
          this.#set({
            phase: { kind: 'grouped', group: { ...group, position: message.position } },
          });
        }
        for (const l of this.#groupListeners) l.task?.(message.position, message.by);
        return;
      }
      case 'prompt': {
        const { prompt } = message;
        // This member's own run waits for the prompt to be read.
        if (prompt.runId !== null && prompt.by === this.participantId) {
          this.#settleRun(prompt.runId, { kind: 'prompt', prompt });
        }
        const heard = [...this.#groupListeners].filter((l) => l.prompt);
        if (heard.length === 0) this.#unheard = [...this.#unheard, prompt].slice(-UNHEARD_KEPT);
        for (const l of heard) l.prompt?.(prompt);
        return;
      }
    }
  }

  #binary(data: Uint8Array): void {
    const decoder = new decoding.Decoder(data);
    const kind = decoding.readVarUint(decoder);
    if (kind === MESSAGE_SYNC) {
      const encoder = new encoding.Encoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      const step = readSyncMessage(decoder, encoder, this.doc, REMOTE);
      if (encoding.length(encoder) > 1) this.#socket.sendBinary(encoding.toUint8Array(encoder));
      if (step === messageYjsSyncStep2 && !this.#state.synced) this.#set({ synced: true });
    } else if (kind === MESSAGE_AWARENESS) {
      applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), REMOTE);
    }
  }

  #status(status: SocketStatus, code?: number): void {
    const online = status === 'open';
    if (!online) {
      // The others' cursors go until the connection is back; waiting runs give up.
      const others = [...this.awareness.getStates().keys()].filter(
        (id) => id !== this.doc.clientID,
      );
      if (others.length) removeAwarenessStates(this.awareness, others, REMOTE);
      for (const runId of [...this.#runs.keys()]) this.#settleRun(runId, null);
    }
    if (status === 'closed' && code !== undefined && this.#state.phase.kind !== 'alone') {
      this.#set({ online, phase: { kind: 'ended', code } });
      return;
    }
    if (online !== this.#state.online) this.#set({ online });
  }

  #awaitChat(messageId: string): void {
    clearTimeout(this.#chatTimers.get(messageId));
    this.#chatTimers.set(
      messageId,
      setTimeout(() => {
        this.#chatTimers.delete(messageId);
        this.#set({
          pending: this.#state.pending.map((l) =>
            l.messageId === messageId ? { ...l, failed: true } : l,
          ),
        });
      }, CHAT_CONFIRM_MS),
    );
  }

  #settleRun(runId: string, answer: RunAnswer | null): void {
    const pending = this.#runs.get(runId);
    if (!pending) return;
    this.#runs.delete(runId);
    clearTimeout(pending.timer);
    pending.resolve(answer);
  }

  #send(message: LiveClientMessage): boolean {
    return this.#socket.send(message);
  }

  #sendBinary(kind: number, write: (encoder: encoding.Encoder) => void): void {
    const encoder = new encoding.Encoder();
    encoding.writeVarUint(encoder, kind);
    write(encoder);
    this.#socket.sendBinary(encoding.toUint8Array(encoder));
  }

  #sendAwareness(): void {
    if (this.#state.phase.kind !== 'grouped') return;
    this.#sendBinary(MESSAGE_AWARENESS, (encoder) => {
      encoding.writeVarUint8Array(
        encoder,
        encodeAwarenessUpdate(this.awareness, [this.doc.clientID]),
      );
    });
  }

  #set(patch: Partial<LiveState>): void {
    this.#state = { ...this.#state, ...patch };
    for (const listener of this.#listeners) listener();
  }
}

function toJson(position: Y.RelativePosition): unknown {
  return Y.relativePositionToJSON(position) as unknown;
}

/** Why the connection ended, in words for the page. */
export function endedReason(code: number): 'session_ended' | 'withdrawn' | 'other_tab' | 'refused' {
  if (code === LIVE_CLOSE.sessionEnded) return 'session_ended';
  if (code === LIVE_CLOSE.withdrawn) return 'withdrawn';
  if (code === LIVE_CLOSE.replaced) return 'other_tab';
  return 'refused';
}
