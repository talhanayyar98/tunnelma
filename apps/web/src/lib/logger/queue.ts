/**
 * The offline event queue: events wait here until the server has confirmed them, so nothing is
 * lost when the network drops or the tab is closed. IndexedDB when the browser offers it,
 * otherwise memory. Adapted from the study kit's IndexedDB store, keyed by event id; ids are
 * UUIDv7, so key order is the order the events happened.
 */
import type { ClientEvent } from '@tunnelma/shared';

export interface EventQueue {
  readonly kind: 'indexeddb' | 'memory';
  /** Adds events; an event already queued is replaced, so adding twice is harmless. */
  put(events: readonly ClientEvent[]): Promise<void>;
  /** The oldest events of a session, at most `limit`. */
  peek(sessionId: string, limit: number): Promise<ClientEvent[]>;
  remove(sessionId: string, eventIds: readonly string[]): Promise<void>;
  count(sessionId: string): Promise<number>;
  /** Removes every event of a session, sent or not. */
  clear(sessionId: string): Promise<void>;
  close(): void;
}

interface Row {
  sessionId: string;
  eventId: string;
  event: ClientEvent;
}

export const DB_NAME = 'tunnelma';
const DB_VERSION = 1;
const EVENTS = 'events';
const OPEN_TIMEOUT_MS = 3000;

/** IndexedDB if it opens in time; memory if it is missing, blocked or too slow. */
export async function openQueue(dbName = DB_NAME): Promise<EventQueue> {
  return (await openIndexedDbQueue(dbName)) ?? new MemoryQueue();
}

export async function openIndexedDbQueue(dbName = DB_NAME): Promise<IndexedDbQueue | null> {
  const factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (!factory) return null;
  try {
    const db = await withTimeout(
      new Promise<IDBDatabase>((resolve, reject) => {
        const req = factory.open(dbName, DB_VERSION);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(EVENTS)) {
            req.result.createObjectStore(EVENTS, { keyPath: ['sessionId', 'eventId'] });
          }
        };
        req.onsuccess = () => {
          resolve(req.result);
        };
        req.onerror = () => {
          reject(req.error ?? new Error('indexedDB.open failed'));
        };
      }),
      OPEN_TIMEOUT_MS,
    );
    db.onversionchange = () => {
      db.close();
    };
    return new IndexedDbQueue(db);
  } catch {
    return null;
  }
}

/** Every key of a session: arrays sort after strings, so [id, []] is above every [id, eventId]. */
function sessionRange(sessionId: string): IDBKeyRange {
  return IDBKeyRange.bound([sessionId], [sessionId, []]);
}

export class IndexedDbQueue implements EventQueue {
  readonly kind = 'indexeddb';
  readonly #db: IDBDatabase;

  constructor(db: IDBDatabase) {
    this.#db = db;
  }

  put(events: readonly ClientEvent[]): Promise<void> {
    const tx = this.#db.transaction(EVENTS, 'readwrite');
    const store = tx.objectStore(EVENTS);
    for (const event of events) {
      const row: Row = { sessionId: event.sessionId, eventId: event.eventId, event };
      store.put(row);
    }
    return done(tx);
  }

  async peek(sessionId: string, limit: number): Promise<ClientEvent[]> {
    const tx = this.#db.transaction(EVENTS, 'readonly');
    const rows = (await request(
      tx.objectStore(EVENTS).getAll(sessionRange(sessionId), limit),
    )) as Row[];
    return rows.map((row) => row.event);
  }

  remove(sessionId: string, eventIds: readonly string[]): Promise<void> {
    const tx = this.#db.transaction(EVENTS, 'readwrite');
    const store = tx.objectStore(EVENTS);
    for (const id of eventIds) store.delete([sessionId, id]);
    return done(tx);
  }

  count(sessionId: string): Promise<number> {
    const tx = this.#db.transaction(EVENTS, 'readonly');
    return request(tx.objectStore(EVENTS).count(sessionRange(sessionId)));
  }

  clear(sessionId: string): Promise<void> {
    const tx = this.#db.transaction(EVENTS, 'readwrite');
    tx.objectStore(EVENTS).delete(sessionRange(sessionId));
    return done(tx);
  }

  close(): void {
    this.#db.close();
  }
}

export class MemoryQueue implements EventQueue {
  readonly kind = 'memory';
  readonly #events = new Map<string, ClientEvent>();

  put(events: readonly ClientEvent[]): Promise<void> {
    for (const event of events) this.#events.set(event.eventId, event);
    return Promise.resolve();
  }

  peek(sessionId: string, limit: number): Promise<ClientEvent[]> {
    return Promise.resolve(this.all(sessionId).slice(0, limit));
  }

  remove(_sessionId: string, eventIds: readonly string[]): Promise<void> {
    for (const id of eventIds) this.#events.delete(id);
    return Promise.resolve();
  }

  count(sessionId: string): Promise<number> {
    return Promise.resolve(this.all(sessionId).length);
  }

  clear(sessionId: string): Promise<void> {
    for (const event of this.all(sessionId)) this.#events.delete(event.eventId);
    return Promise.resolve();
  }

  /** Every queued event of a session, oldest first (used for the unload spill). */
  all(sessionId: string): ClientEvent[] {
    return [...this.#events.values()]
      .filter((e) => e.sessionId === sessionId)
      .sort((a, b) => (a.eventId < b.eventId ? -1 : 1));
  }

  close(): void {
    this.#events.clear();
  }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error('IndexedDB request failed'));
    };
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => {
      resolve();
    };
    tx.onerror = () => {
      reject(tx.error ?? new Error('IndexedDB transaction failed'));
    };
    tx.onabort = () => {
      reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    };
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`timed out after ${String(ms)} ms`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
