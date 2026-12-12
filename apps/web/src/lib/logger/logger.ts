/**
 * The event logger: stamps events with ids and times, checks them against the shared schema,
 * keeps them in the offline queue and has the uploader send them. One logger per session page.
 */
import type { ClientEvent, EventType, PayloadOf } from '@tunnelma/shared';
import {
  BATCH_MAX_EVENTS,
  ClientEvent as ClientEventSchema,
  SCHEMA_VERSION,
  newId,
} from '@tunnelma/shared';
import { z } from 'zod';

import type { LastSeen, TimeSource } from './clock';
import { browserTimeSource, SessionClock } from './clock';
import { ClockSync, readServerClock } from './clock-sync';
import { checkPlainData } from './guard';
import {
  clearLastSeen,
  clearSpill,
  loadLastSeen,
  saveLastSeen,
  spill,
  takeSpill,
} from './lifecycle';
import { watchPage } from './page-events';
import type { EventQueue } from './queue';
import { MemoryQueue, openQueue } from './queue';
import type { UploadState } from './uploader';
import { Uploader } from './uploader';

export interface LoggerIdentity {
  studyId: string;
  sessionId: string;
  participantId: string;
  groupId?: string | null;
}

export interface LoggerOptions {
  identity: LoggerIdentity;
  /** The participant's token for `POST /api/events`. */
  token: string;
  /** When the session started (ISO); places the clock if this browser has no saved clock state. */
  startedAt: string;
  onUploadState?: (state: UploadState) => void;
  /** For tests. */
  queue?: EventQueue;
  fetch?: typeof fetch;
  time?: TimeSource;
  /** Watch the page's lifecycle and sync the clock (default true; off in tests). */
  live?: boolean;
}

const LAST_SEEN_INTERVAL_MS = 2_000;

export class Logger {
  readonly #id: LoggerIdentity;
  /** Set once the participant's group forms; events from then on carry it. */
  #groupId: string | null;
  readonly #queue: EventQueue;
  readonly #clock: SessionClock;
  readonly #uploader: Uploader;
  readonly #sync: ClockSync;
  readonly #live: boolean;
  /** Events logged but not yet confirmed in the queue. */
  readonly #unsaved = new Map<string, ClientEvent>();
  #writing: Promise<void> | null = null;
  #sinceNudge = 0;
  #spilled = false;
  #closed = false;
  #stopWatching: () => void = () => undefined;
  #lastSeenTimer: ReturnType<typeof setInterval> | undefined;
  /** This page load, and the number of the last event it logged: a gap shows a lost event. */
  readonly #pageLoadId = newId();
  #seq = 0;

  private constructor(options: LoggerOptions, queue: EventQueue, clock: SessionClock) {
    this.#id = options.identity;
    this.#groupId = options.identity.groupId ?? null;
    this.#queue = queue;
    this.#clock = clock;
    this.#live = options.live ?? true;
    this.#uploader = new Uploader({
      queue,
      sessionId: this.#id.sessionId,
      token: options.token,
      ...(options.fetch && { fetch: options.fetch }),
      onState: options.onUploadState ?? (() => undefined),
      onRejected: (results) => {
        console.warn('[logger] the server refused events', results);
      },
    });
    this.#sync = new ClockSync({
      read: (signal) => readServerClock(signal, options.time, options.fetch),
      onRound: (readings, estimateMs) => {
        this.log('clock.sync', { readings, estimateMs });
      },
    });
  }

  /** Opens the queue, recovers anything the previous page spilled, and starts sending. */
  static async open(options: LoggerOptions): Promise<Logger> {
    const { sessionId } = options.identity;
    const time = options.time ?? browserTimeSource;
    const queue = options.queue ?? (await openQueue());
    const recovered = takeSpill(sessionId);
    if (recovered.events.length) await queue.put(recovered.events);
    const lastSeen = latest(loadLastSeen(sessionId), recovered.lastSeen);
    const clock = lastSeen
      ? SessionClock.resume(lastSeen, time)
      : SessionClock.startingAt(time.wallNow() - Date.parse(options.startedAt), time);
    const logger = new Logger(options, queue, clock);
    logger.#start();
    return logger;
  }

  /** Where events wait before they are sent: IndexedDB, or memory if the browser blocks it. */
  get queueKind(): EventQueue['kind'] {
    return this.#queue.kind;
  }

  get uploadState(): UploadState {
    return this.#uploader.state;
  }

  /** The participant's group formed (or was found again): later events belong to it. */
  setGroup(groupId: string): void {
    this.#groupId = groupId;
  }

  /** Session time in ms (`clientMono` of an event logged now). */
  now(): number {
    return this.#clock.now();
  }

  /** Records an event. Returns its id, or null if it was refused (and reported in the console). */
  log<T extends EventType>(type: T, payload: PayloadOf<T>): string | null {
    if (this.#closed) return null;
    const offset = this.#sync.estimate;
    const candidate = {
      eventId: newId(),
      schemaVersion: SCHEMA_VERSION,
      studyId: this.#id.studyId,
      sessionId: this.#id.sessionId,
      participantId: this.#id.participantId,
      ...(this.#groupId && { groupId: this.#groupId }),
      type,
      clientTs: new Date(this.#clock.wallNow()).toISOString(),
      clientMono: this.#clock.now(),
      pageLoadId: this.#pageLoadId,
      seq: this.#seq + 1,
      ...(offset !== undefined && { clockOffsetMs: offset }),
      payload,
    };
    const problem = checkPlainData(candidate);
    if (problem) {
      console.error(`[logger] refused a ${type} event: ${problem}`);
      return null;
    }
    const parsed = ClientEventSchema.safeParse(candidate);
    if (!parsed.success) {
      console.error(`[logger] refused a ${type} event:\n${z.prettifyError(parsed.error)}`);
      return null;
    }
    // Only events that will be sent take a number, so a gap really means a lost event.
    this.#seq += 1;
    this.#unsaved.set(parsed.data.eventId, parsed.data);
    this.#scheduleWrite();
    return parsed.data.eventId;
  }

  /**
   * At the end of the session: waits until every event is in the queue, then sends everything,
   * retrying for up to `timeoutMs`. True if the server has every event. Logging stops either way.
   */
  async finish(timeoutMs = 20_000): Promise<boolean> {
    this.#stopTimers();
    await this.#settle();
    const drained = await this.#uploader.drain(timeoutMs);
    if (drained) {
      clearLastSeen(this.#id.sessionId);
      clearSpill(this.#id.sessionId);
    }
    this.close();
    return drained;
  }

  /** Stops logging; events not yet sent stay in the queue for the next page load. */
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#stopTimers();
    this.#stopWatching();
    if (this.#unsaved.size) this.#leaving();
    void this.#settle().finally(() => {
      this.#queue.close();
    });
  }

  /**
   * After the participant withdrew: stops logging and removes this session's events from the
   * browser, sent or not, so nothing of theirs stays on the computer.
   */
  async discard(): Promise<void> {
    this.#closed = true;
    this.#stopTimers();
    this.#stopWatching();
    await this.#settle();
    this.#unsaved.clear();
    clearLastSeen(this.#id.sessionId);
    clearSpill(this.#id.sessionId);
    try {
      await this.#queue.clear(this.#id.sessionId);
    } finally {
      this.#queue.close();
    }
  }

  /** For tests: resolves when every logged event is in the queue. */
  async settled(): Promise<void> {
    await this.#settle();
  }

  /** For tests and the page: send what is queued now. */
  async flush(): Promise<void> {
    await this.#settle();
    await this.#uploader.flush();
  }

  #start(): void {
    this.#uploader.start();
    this.#lastSeenTimer = setInterval(() => {
      saveLastSeen(this.#id.sessionId, this.#clock.lastSeen());
    }, LAST_SEEN_INTERVAL_MS);
    if (!this.#live) return;
    this.#sync.start();
    // A page load fires no visibility event, so record the state it starts in.
    this.log('page.state', { state: document.visibilityState === 'hidden' ? 'hidden' : 'visible' });
    this.#stopWatching = watchPage({
      state: (state) => {
        this.log('page.state', { state });
      },
      leaving: () => {
        this.#leaving();
      },
      back: () => {
        this.#sync.again();
        this.#uploader.nudge();
      },
    });
  }

  #stopTimers(): void {
    this.#uploader.stop();
    this.#sync.stop();
    if (this.#lastSeenTimer !== undefined) clearInterval(this.#lastSeenTimer);
    this.#lastSeenTimer = undefined;
  }

  /** The page may be going away: save synchronously what IndexedDB may not get, then send. */
  #leaving(): void {
    const lastSeen = this.#clock.lastSeen();
    saveLastSeen(this.#id.sessionId, lastSeen);
    const pending = new Map<string, ClientEvent>();
    if (this.#queue instanceof MemoryQueue) {
      for (const event of this.#queue.all(this.#id.sessionId)) pending.set(event.eventId, event);
    }
    for (const [id, event] of this.#unsaved) pending.set(id, event);
    if (pending.size) this.#spilled = spill(this.#id.sessionId, [...pending.values()], lastSeen);
    if (!this.#closed) void this.#uploader.flush({ keepalive: true });
  }

  #scheduleWrite(): void {
    this.#writing ??= this.#write().finally(() => {
      this.#writing = null;
      if (this.#unsaved.size && !this.#closed) this.#scheduleWrite();
    });
  }

  async #write(): Promise<void> {
    // Let events logged in the same task join this write.
    await Promise.resolve();
    const batch = [...this.#unsaved.values()];
    if (!batch.length) return;
    try {
      await this.#queue.put(batch);
    } catch (error) {
      console.error('[logger] could not queue events; trying again shortly', error);
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      return;
    }
    for (const event of batch) this.#unsaved.delete(event.eventId);
    if (this.#spilled && !this.#unsaved.size && this.#queue.kind === 'indexeddb') {
      clearSpill(this.#id.sessionId);
      this.#spilled = false;
    }
    this.#sinceNudge += batch.length;
    if (this.#sinceNudge >= BATCH_MAX_EVENTS) {
      this.#sinceNudge = 0;
      this.#uploader.nudge();
    }
  }

  async #settle(): Promise<void> {
    while (this.#writing) await this.#writing;
  }
}

function latest(a: LastSeen | null, b: LastSeen | null): LastSeen | null {
  if (!a) return b;
  if (!b) return a;
  return b.t > a.t ? b : a;
}
