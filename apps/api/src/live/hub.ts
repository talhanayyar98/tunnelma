/**
 * The live connection of group sessions (ADR 0013): accepts WebSocket upgrades on /api/live,
 * checks each browser's first message, and passes it to the waiting room or its group's room.
 */
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import type { LiveClientMessage } from '@tunnelma/shared';
import {
  LIVE_CLOSE,
  LIVE_HELLO_TIMEOUT_MS,
  LIVE_MAX_MESSAGE_BYTES,
  LIVE_PATH,
  LIVE_PING_INTERVAL_MS,
  LiveClientMessage as LiveClientMessageSchema,
} from '@tunnelma/shared';
import type { RawData } from 'ws';
import { WebSocketServer } from 'ws';

import type { Collections, SessionDoc } from '../db';
import { stringValue } from '../db';
import { endFinishedGroups, formGroup } from '../services/groups';
import { hashToken } from '../services/tokens';
import { Connection } from './connection';
import { Room } from './room';
import { WaitingRoom, waitingKey } from './waiting-room';

/** What the rest of the API tells the live connection. */
export interface LiveNotifier {
  /** A session ended over HTTP (Finish, withdrawal). */
  sessionEnded(session: Pick<SessionDoc, '_id' | 'groupId'>): void;
  /** A participant withdrew: their connections close. */
  participantWithdrawn(participantId: string): void;
}

export interface LiveHubDeps {
  c: Collections;
  now?: () => Date;
  /** False while the database is being prepared: connections are turned away. */
  ready?: () => boolean;
  log?: (message: string, error?: unknown) => void;
}

/** An empty room stays loaded this long, so a reload does not reload it from the database. */
const ROOM_LINGER_MS = 30_000;

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  return new Uint8Array(data);
}

function textOf(data: RawData): string {
  return Buffer.from(toBytes(data)).toString('utf8');
}

/** A text message from a browser, or null if it is not valid. */
function parseMessage(text: string): LiveClientMessage | null {
  try {
    const parsed = LiveClientMessageSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export class LiveHub implements LiveNotifier {
  readonly #c: Collections;
  readonly #now: () => Date;
  readonly #ready: () => boolean;
  readonly #log: (message: string, error?: unknown) => void;
  readonly #wss = new WebSocketServer({ noServer: true, maxPayload: LIVE_MAX_MESSAGE_BYTES });
  readonly #waiting = new WaitingRoom();
  /** Every accepted connection, by session. */
  readonly #bySession = new Map<string, Connection>();
  readonly #rooms = new Map<string, Promise<Room>>();
  readonly #linger = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #heartbeat: ReturnType<typeof setInterval>;
  #closing = false;

  constructor(deps: LiveHubDeps) {
    this.#c = deps.c;
    this.#now = deps.now ?? (() => new Date());
    this.#ready = deps.ready ?? (() => true);
    this.#log =
      deps.log ??
      ((message, error) => {
        console.error(`[api] live: ${message}`, error ?? '');
      });
    this.#heartbeat = setInterval(() => {
      for (const client of this.#wss.clients) {
        const conn = this.#connOf.get(client);
        if (conn && !conn.alive) {
          client.terminate();
          continue;
        }
        if (conn) conn.alive = false;
        client.ping();
      }
    }, LIVE_PING_INTERVAL_MS);
    this.#heartbeat.unref();
  }

  readonly #connOf = new WeakMap<object, Connection>();

  /** For the HTTP server's 'upgrade' event. */
  readonly handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    const path = (req.url ?? '').split('?')[0];
    if (path !== LIVE_PATH) {
      socket.destroy();
      return;
    }
    this.#wss.handleUpgrade(req, socket, head, (ws) => {
      const conn = new Connection(ws);
      this.#connOf.set(ws, conn);
      if (this.#closing || !this.#ready()) {
        // 1013: try again later.
        conn.close(1013, 'Tunnelma is starting. Try again in a moment.');
        return;
      }
      this.#accept(conn);
    });
  };

  /** The waiting room and the groups now in memory, for tests. */
  get waiting(): WaitingRoom {
    return this.#waiting;
  }

  sessionEnded(session: Pick<SessionDoc, '_id' | 'groupId'>): void {
    const conn = this.#bySession.get(session._id);
    if (conn?.waiting) this.#leaveWaiting(conn);
    if (conn && !session.groupId) conn.close(LIVE_CLOSE.sessionEnded, 'The session has ended.');
    if (!session.groupId) return;
    const room = this.#rooms.get(session.groupId);
    if (room) {
      void room
        .then((r) => r.memberEnded(session._id))
        .catch((error: unknown) => {
          this.#log('could not end a member’s session in the room', error);
        });
    } else {
      void endFinishedGroups(this.#c, { _id: session.groupId }).catch((error: unknown) => {
        this.#log('could not end a group', error);
      });
    }
  }

  participantWithdrawn(participantId: string): void {
    for (const conn of [...this.#bySession.values()]) {
      if (conn.participantId !== participantId) continue;
      if (conn.waiting) this.#leaveWaiting(conn);
      const session = conn.session;
      if (session) this.sessionEnded({ _id: session._id, groupId: conn.groupId });
      conn.close(LIVE_CLOSE.withdrawn, 'You have withdrawn from this study.');
    }
  }

  /** Saves every room and closes every connection (on shutdown). */
  async close(): Promise<void> {
    this.#closing = true;
    clearInterval(this.#heartbeat);
    for (const timer of this.#linger.values()) clearTimeout(timer);
    for (const client of this.#wss.clients) client.close(1001, 'The server is restarting.');
    const rooms = [...this.#rooms.values()].map((room) =>
      room.then(
        (r) => r.close(),
        () => undefined,
      ),
    );
    await Promise.all(rooms);
    this.#rooms.clear();
    this.#wss.close();
  }

  // --- Connections ---

  #accept(conn: Connection): void {
    const timeout = setTimeout(() => {
      conn.close(LIVE_CLOSE.helloTimeout, 'No hello in time.');
    }, LIVE_HELLO_TIMEOUT_MS);
    let hello: Promise<boolean> | null = null;

    conn.ws.on('pong', () => {
      conn.alive = true;
    });
    conn.ws.on('message', (data, isBinary) => {
      if (!conn.allow(this.#now().getTime())) {
        conn.close(LIVE_CLOSE.badMessage, 'Too many messages.');
        return;
      }
      if (!hello) {
        clearTimeout(timeout);
        hello = this.#hello(conn, isBinary ? null : textOf(data));
        return;
      }
      // Messages that arrive while the hello is checked wait for it.
      void hello.then((accepted) => {
        if (accepted) this.#receive(conn, data, isBinary);
      });
    });
    conn.ws.on('close', () => {
      clearTimeout(timeout);
      this.#closed(conn);
    });
    conn.ws.on('error', (error) => {
      this.#log('connection error', error);
    });
  }

  async #hello(conn: Connection, text: string | null): Promise<boolean> {
    const message = text === null ? null : parseMessage(text);
    if (message?.type !== 'hello') {
      conn.close(LIVE_CLOSE.badHello, 'The first message must be hello.');
      return false;
    }
    try {
      const participant = await this.#c.participants.findOne({
        tokenHashes: stringValue(hashToken(message.token)),
      });
      const session = participant
        ? await this.#c.sessions.findOne({
            _id: message.sessionId,
            participantId: participant._id,
          })
        : null;
      if (!participant || !session) {
        conn.close(LIVE_CLOSE.unknownParticipant, 'Please join the study again.');
        return false;
      }
      if (participant.withdrawnAt) {
        conn.close(LIVE_CLOSE.withdrawn, 'You have withdrawn from this study.');
        return false;
      }
      if (session.status !== 'active') {
        conn.close(LIVE_CLOSE.sessionEnded, 'The session has ended.');
        return false;
      }
      if (session.groupState === null) {
        conn.close(LIVE_CLOSE.notGroupSession, 'This session is not group work.');
        return false;
      }
      if (!conn.open) return false;
      conn.participant = participant;
      conn.session = session;
      const previous = this.#bySession.get(session._id);
      if (previous && previous !== conn) {
        previous.close(LIVE_CLOSE.replaced, 'This session was opened again.');
        this.#closed(previous);
      }
      this.#bySession.set(session._id, conn);

      if (session.groupState === 'alone') {
        conn.send({ type: 'alone' });
        conn.close(1000, 'Working alone.');
        return false;
      }
      if (session.groupState === 'waiting') await this.#enterWaiting(conn, session);
      else if (session.groupId) await this.#joinRoom(conn, session.groupId);
      return true;
    } catch (error) {
      this.#log('could not accept a connection', error);
      conn.close(1011, 'Something went wrong.');
      return false;
    }
  }

  #receive(conn: Connection, data: RawData, isBinary: boolean): void {
    if (isBinary) {
      const groupId = conn.groupId;
      if (!groupId) return;
      void this.#rooms
        .get(groupId)
        ?.then((room) => {
          room.handleBinary(conn, toBytes(data));
        })
        .catch((error: unknown) => {
          this.#log('could not handle a document message', error);
        });
      return;
    }
    const message = parseMessage(textOf(data));
    if (!message) {
      conn.close(LIVE_CLOSE.badMessage, 'A message was not valid.');
      return;
    }
    if (message.type === 'alone') {
      void this.#startAlone(conn).catch((error: unknown) => {
        this.#log('could not start a session alone', error);
      });
      return;
    }
    const groupId = conn.groupId;
    if (!groupId) return;
    void this.#rooms
      .get(groupId)
      ?.then((room) => {
        room.handleMessage(conn, message);
      })
      .catch((error: unknown) => {
        this.#log('could not handle a message', error);
      });
  }

  #closed(conn: Connection): void {
    if (conn.waiting) this.#leaveWaiting(conn);
    if (this.#bySession.get(conn.sessionId) === conn) this.#bySession.delete(conn.sessionId);
    const groupId = conn.groupId;
    if (groupId) {
      void this.#rooms
        .get(groupId)
        ?.then((room) => {
          room.leave(conn);
        })
        .catch(() => undefined);
    }
  }

  // --- The waiting room ---

  async #enterWaiting(conn: Connection, session: SessionDoc): Promise<void> {
    const [condition, study] = await Promise.all([
      this.#c.conditions.findOne({ _id: session.conditionId }),
      this.#c.studies.findOne({ _id: session.studyId }),
    ]);
    if (!condition || !study || !conn.participant) return;
    const key = waitingKey({
      studyId: session.studyId,
      conditionId: session.conditionId,
      index: session.index,
      tasks: session.tasks,
      team: conn.participant.team,
      isTest: conn.participant.isTest,
    });
    const since = session.startedAt.getTime();
    const wait = study.grouping.waitMinutes;
    conn.waiting = {
      key,
      size: condition.groupSize,
      aloneFrom: wait === null ? null : since + wait * 60_000,
    };
    const members = this.#waiting.add({
      sessionId: session._id,
      participantId: session.participantId,
      key,
      size: condition.groupSize,
      since,
    });
    if (members) await this.#form(members.map((m) => m.sessionId));
    else this.#announceWaiting(key);
  }

  #leaveWaiting(conn: Connection): void {
    const key = this.#waiting.remove(conn.sessionId);
    conn.waiting = null;
    if (key !== null) this.#announceWaiting(key);
  }

  /** Tells everyone waiting under a key how many are there. */
  #announceWaiting(key: string): void {
    const entries = this.#waiting.entries(key);
    const now = this.#now().toISOString();
    for (const entry of entries) {
      const conn = this.#bySession.get(entry.sessionId);
      if (!conn?.waiting) continue;
      conn.send({
        type: 'waiting',
        waiting: entries.length,
        size: conn.waiting.size,
        since: new Date(entry.since).toISOString(),
        aloneFrom:
          conn.waiting.aloneFrom === null ? null : new Date(conn.waiting.aloneFrom).toISOString(),
        now,
      });
    }
  }

  async #form(sessionIds: string[]): Promise<void> {
    const group = await formGroup(this.#c, sessionIds, this.#now());
    const conns = sessionIds.flatMap((id) => {
      const conn = this.#bySession.get(id);
      return conn ? [conn] : [];
    });
    if (!group) {
      // Someone stopped waiting meanwhile: the others wait on.
      for (const conn of conns) {
        const session = conn.open ? await this.#c.sessions.findOne({ _id: conn.sessionId }) : null;
        if (session?.status === 'active' && session.groupState === 'waiting') {
          await this.#enterWaiting(conn, session);
        } else {
          conn.waiting = null;
        }
      }
      return;
    }
    for (const conn of conns) {
      conn.waiting = null;
      if (conn.open) await this.#joinRoom(conn, group._id);
    }
  }

  async #startAlone(conn: Connection): Promise<void> {
    const waiting = conn.waiting;
    const now = this.#now();
    if (waiting?.aloneFrom == null || now.getTime() < waiting.aloneFrom) return;
    const result = await this.#c.sessions.updateOne(
      { _id: conn.sessionId, status: 'active', groupState: 'waiting' },
      { $set: { groupState: 'alone', lastSeenAt: now } },
    );
    this.#leaveWaiting(conn);
    if (result.modifiedCount === 1) {
      conn.send({ type: 'alone' });
      conn.close(1000, 'Working alone.');
    }
  }

  // --- Rooms ---

  #room(groupId: string): Promise<Room> {
    let room = this.#rooms.get(groupId);
    if (!room) {
      room = Room.load({ c: this.#c, now: this.#now, log: this.#log }, groupId).then((loaded) => {
        loaded.onEmpty = () => {
          this.#scheduleUnload(groupId);
        };
        return loaded;
      });
      room.catch(() => {
        this.#rooms.delete(groupId);
      });
      this.#rooms.set(groupId, room);
    }
    return room;
  }

  async #joinRoom(conn: Connection, groupId: string): Promise<void> {
    const timer = this.#linger.get(groupId);
    if (timer) {
      clearTimeout(timer);
      this.#linger.delete(groupId);
    }
    const room = await this.#room(groupId);
    if (!room.isMember(conn.participantId)) {
      conn.close(LIVE_CLOSE.unknownParticipant, 'You are not in this group.');
      return;
    }
    if (conn.open) room.join(conn);
  }

  #scheduleUnload(groupId: string): void {
    if (this.#linger.has(groupId) || this.#closing) return;
    this.#linger.set(
      groupId,
      setTimeout(() => {
        this.#linger.delete(groupId);
        const room = this.#rooms.get(groupId);
        if (!room) return;
        void room.then(async (r) => {
          if (!r.empty) return;
          this.#rooms.delete(groupId);
          await r.close();
        });
      }, ROOM_LINGER_MS),
    );
  }
}
