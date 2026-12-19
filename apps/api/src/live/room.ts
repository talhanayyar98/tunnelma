/**
 * A room: one active group on the live connection. It holds the group's shared document and
 * cursors, records every edit for its author, and passes on chat, runs and task changes. The
 * document is saved to MongoDB every few seconds and when the room closes.
 */
import type {
  ChatLine,
  CollaborationConfig,
  LiveClientMessage,
  LiveGroup,
  LiveMember,
  LivePrompt,
  PayloadOf,
  ScriptKind,
  SharedRun,
  StudyLanguage,
} from '@tunnelma/shared';
import { CODE_LIMIT, LIVE_CLOSE, newId, scriptPromptText, scriptReason } from '@tunnelma/shared';
import { Binary, MongoBulkWriteError } from 'mongodb';
import { Awareness, removeAwarenessStates } from 'y-protocols/awareness';
import * as Y from 'yjs';

import type { Collections, ConditionDoc, EventDoc, GroupDoc, SessionDoc } from '../db';
import { toEvent } from '../db/mappers';
import { memberSessionOf, openSnapshots, taskTextName } from '../services/groups';
import type { ScriptDecision, ScriptMemory, Typed } from '../services/scripts/rules';
import {
  emptyMemory,
  explainBeforeRun,
  nextDriver,
  remember,
  roleSwapDue,
  turnTaking,
} from '../services/scripts/rules';
import type { Connection } from './connection';
import type { MemberSession } from './events';
import { memberEvent } from './events';
import { awarenessMessage, readMessage, syncStep1Message, updateMessage } from './protocol';
import type { RecordedEdit } from './recorder';
import { EditRecorder, observeTask } from './recorder';

export interface RoomDeps {
  c: Collections;
  now: () => Date;
  log: (message: string, error?: unknown) => void;
}

/** How often the room flushes edits, saves and takes snapshots. */
const TICK_MS = 250;
const SAVE_EVERY_MS = 2_000;
const SNAPSHOT_EVERY_MS = 30_000;
/** Sessions' lastSeenAt is updated at most this often per connection. */
const TOUCH_EVERY_MS = 30_000;
/** A member who connects this soon after a prompt still gets it (roles and turn-taking). */
const PROMPT_REPLAY_MS = 60_000;

interface Member extends MemberSession {
  label: GroupDoc['members'][number]['label'];
  finished: boolean;
}

/** A prompt the group was given, before it is worded for each member. */
interface GroupPrompt {
  triggerId: string;
  script: ScriptKind;
  reason: string;
  runId: string | null;
  by: string | null;
  first: boolean;
  at: number;
}

/** What the scripts know when a room loads: earlier triggers and the recent typing. */
export interface ScriptHistory {
  memory: ScriptMemory;
  typed: Typed[];
  rolesGiven: boolean;
}

export class Room {
  readonly id: string;
  readonly #deps: RoomDeps;
  readonly #group: GroupDoc;
  readonly #condition: ConditionDoc;
  readonly #taskIds: string[];
  readonly #members: Map<string, Member>;
  readonly #doc = new Y.Doc();
  readonly #awareness: Awareness;
  readonly #recorder: EditRecorder;
  readonly #conns = new Map<string, Connection>();
  readonly #chat: ChatLine[];
  readonly #snapshotVersion = new Map<string, number>();
  readonly #timer: ReturnType<typeof setInterval>;
  readonly #config: CollaborationConfig;
  /** The study's language, in which prompts and their reasons are worded. */
  readonly #language: StudyLanguage;
  #memory: ScriptMemory;
  #typed: Typed[];
  /** Time with at least one member connected since roles last changed. */
  #connectedMs = 0;
  #lastTick: number;
  /** Prompts given lately, for members who connect a moment later. */
  #recent: GroupPrompt[] = [];
  #writes: Promise<void> = Promise.resolve();
  #dirty = false;
  #lastSave = 0;
  #lastSnapshot = 0;
  #closed = false;
  /** Called when the last connection leaves or the group ends. */
  onEmpty: () => void = () => undefined;

  private constructor(
    deps: RoomDeps,
    group: GroupDoc,
    condition: ConditionDoc,
    language: StudyLanguage,
    sessions: SessionDoc[],
    chat: ChatLine[],
    state: Uint8Array | null,
    versions: Record<string, number>,
    history: ScriptHistory,
  ) {
    this.#deps = deps;
    this.id = group._id;
    this.#group = group;
    this.#condition = condition;
    this.#config = condition.collaboration;
    this.#language = language;
    this.#memory = history.memory;
    this.#typed = history.typed;
    this.#lastTick = deps.now().getTime();
    this.#taskIds = (sessions[0]?.tasks ?? []).map((t) => t.id);
    this.#members = new Map(
      group.members.flatMap((m) => {
        const session = sessions.find((s) => s._id === m.sessionId);
        if (!session) return [];
        const member: Member = {
          ...memberSessionOf(session),
          label: m.label,
          finished: session.status === 'ended',
        };
        return [[m.participantId, member] as const];
      }),
    );
    this.#chat = chat;
    if (state) Y.applyUpdate(this.#doc, state, 'load');
    for (const [taskId, version] of Object.entries(versions)) {
      this.#snapshotVersion.set(taskId, version);
    }
    this.#recorder = new EditRecorder(new Map(Object.entries(versions)), (edit) => {
      this.#recorded(edit);
    });
    for (const taskId of this.#taskIds) {
      observeTask(
        this.#doc.getText(taskTextName(taskId)),
        taskId,
        this.#recorder,
        (origin) => this.#authorOf(origin),
        () => this.#deps.now().getTime(),
      );
    }
    this.#doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.#dirty = true;
      const message = updateMessage(update);
      for (const conn of this.#conns.values()) if (conn !== origin) conn.sendBinary(message);
    });

    this.#awareness = new Awareness(this.#doc);
    // The server shows no cursor of its own.
    this.#awareness.setLocalState(null);
    this.#awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const changed = [...added, ...updated, ...removed];
        const conn = this.#connOf(origin);
        if (conn) {
          for (const id of [...added, ...updated]) conn.awarenessIds.add(id);
          for (const id of removed) conn.awarenessIds.delete(id);
        }
        const message = awarenessMessage(this.#awareness, changed);
        for (const other of this.#conns.values()) if (other !== conn) other.sendBinary(message);
      },
    );

    this.#timer = setInterval(() => {
      this.#tick();
    }, TICK_MS);
    this.#timer.unref();

    // Roles are given once, when the group's room first opens (just after it formed).
    if (this.#config.roleSwap.on && !history.rolesGiven && group.endedAt === null) {
      const driverId = group.driverId ?? this.#activeMembers()[0]?.participantId ?? null;
      if (driverId !== null) {
        this.#group.driverId = driverId;
        this.#trigger(
          {
            script: 'role_swap',
            outcome: 'delivered',
            reason: scriptReason('role_swap', this.#config, { first: true }, this.#language),
          },
          { driverId, first: true },
        );
      }
    }
  }

  /** Loads a group's room from the database. */
  static async load(deps: RoomDeps, groupId: string): Promise<Room> {
    const { c } = deps;
    const group = await c.groups.findOne({ _id: groupId });
    if (!group) throw new Error(`No group ${groupId}.`);
    const sessionIds = group.members.map((m) => m.sessionId);
    const [condition, study, sessions, shared, chat, history] = await Promise.all([
      c.conditions.findOne({ _id: group.conditionId }),
      c.studies.findOne({ _id: group.studyId }, { projection: { language: 1 } }),
      c.sessions.find({ _id: { $in: sessionIds } }).toArray(),
      c.groupDocs.findOne({ _id: groupId }),
      c.events
        .find({ sessionId: { $in: sessionIds }, type: 'chat.message' })
        .sort({ serverTs: 1, _id: 1 })
        .toArray(),
      scriptHistory(c, sessionIds, deps.now()),
    ]);
    if (!condition) throw new Error(`Group ${groupId} has no condition.`);
    const lines: ChatLine[] = chat.map(toEvent).flatMap((e) =>
      e.type === 'chat.message'
        ? [
            {
              messageId: e.payload.messageId,
              participantId: e.participantId,
              taskId: e.payload.taskId,
              text: e.payload.text,
              at: e.serverTs,
            },
          ]
        : [],
    );
    return new Room(
      deps,
      group,
      condition,
      study?.language ?? 'en',
      sessions,
      lines,
      shared ? new Uint8Array(shared.state.buffer) : null,
      shared?.versions ?? {},
      history,
    );
  }

  get empty(): boolean {
    return this.#conns.size === 0;
  }

  get closed(): boolean {
    return this.#closed;
  }

  isMember(participantId: string): boolean {
    return this.#members.has(participantId);
  }

  /** A member's browser connects: it gets the group, the chat and the document. */
  join(conn: Connection): void {
    const member = this.#members.get(conn.participantId);
    if (!member || member.finished || this.#closed) {
      conn.close(LIVE_CLOSE.sessionEnded, 'The session has ended.');
      return;
    }
    const previous = this.#conns.get(conn.participantId);
    if (previous && previous !== conn) this.leave(previous);
    const wasOnline = previous !== undefined;
    this.#conns.set(conn.participantId, conn);
    conn.groupId = this.id;
    conn.send({ type: 'group', group: this.#liveGroup(conn.participantId) });
    conn.send({ type: 'chat', lines: this.#chat });
    conn.sendBinary(syncStep1Message(this.#doc));
    if (this.#awareness.getStates().size > 0) conn.sendBinary(awarenessMessage(this.#awareness));
    const now = this.#deps.now().getTime();
    this.#recent = this.#recent.filter((p) => now - p.at < PROMPT_REPLAY_MS);
    for (const prompt of this.#recent) {
      conn.send({ type: 'prompt', prompt: this.#promptFor(prompt, conn.participantId) });
    }
    if (!wasOnline) this.#presence(member, 'online');
    this.#broadcastMembers();
  }

  /** A member's connection closed. */
  leave(conn: Connection): void {
    if (this.#conns.get(conn.participantId) !== conn) return;
    this.#conns.delete(conn.participantId);
    removeAwarenessStates(this.#awareness, [...conn.awarenessIds], null);
    const member = this.#members.get(conn.participantId);
    if (member && !member.finished) this.#presence(member, 'offline');
    this.#broadcastMembers();
    if (this.#conns.size === 0) this.onEmpty();
  }

  handleBinary(conn: Connection, data: Uint8Array): void {
    if (this.#conns.get(conn.participantId) !== conn) return;
    try {
      const reply = readMessage(data, this.#doc, this.#awareness, conn);
      if (reply) conn.sendBinary(reply);
    } catch (error) {
      this.#deps.log(`unreadable message from a member of group ${this.#group.code}`, error);
      conn.close(LIVE_CLOSE.badMessage, 'A message could not be read.');
    }
    this.#touch(conn);
  }

  handleMessage(conn: Connection, message: LiveClientMessage): void {
    if (this.#conns.get(conn.participantId) !== conn) return;
    this.#touch(conn);
    switch (message.type) {
      case 'chat.send':
        this.#chatSend(conn, message);
        break;
      case 'run.request':
        this.#runRequest(conn, message.runId, message.taskId, message.confirmed);
        break;
      case 'run.result':
        this.#runResult(conn, message.run);
        break;
      case 'task.goto':
        this.#taskGoto(conn, message.position);
        break;
      case 'hello':
      case 'alone':
        break;
    }
  }

  /** A member's session ended (Finish, withdrawal or timeout). Ends the group after the last. */
  async memberEnded(sessionId: string): Promise<void> {
    const member = [...this.#members.values()].find((m) => m.sessionId === sessionId);
    if (!member || member.finished) return;
    this.#recorder.flush();
    member.finished = true;
    const conn = this.#conns.get(member.participantId);
    if (conn) {
      conn.close(LIVE_CLOSE.sessionEnded, 'The session has ended.');
      this.#conns.delete(member.participantId);
      removeAwarenessStates(this.#awareness, [...conn.awarenessIds], null);
    }
    if (this.#group.driverId === member.participantId && this.#activeMembers().length > 0) {
      this.#swapRoles(true);
    }
    this.#broadcastMembers();
    if ([...this.#members.values()].every((m) => m.finished)) {
      const now = this.#deps.now();
      await this.#deps.c.groups.updateOne(
        { _id: this.id, endedAt: null },
        { $set: { endedAt: now } },
      );
      for (const other of this.#conns.values()) {
        other.close(LIVE_CLOSE.sessionEnded, 'The group has ended.');
      }
      this.#conns.clear();
      this.onEmpty();
    } else if (this.#conns.size === 0) {
      this.onEmpty();
    }
  }

  /** Saves everything and stops. */
  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    clearInterval(this.#timer);
    this.#recorder.flush();
    await this.#save();
    await this.#writes;
    this.#awareness.destroy();
    this.#doc.destroy();
  }

  // --- Internals ---

  #connOf(origin: unknown): Connection | null {
    for (const conn of this.#conns.values()) if (conn === origin) return conn;
    return null;
  }

  #authorOf(origin: unknown): string | null {
    return this.#connOf(origin)?.participantId ?? null;
  }

  #activeMembers(): Member[] {
    return [...this.#members.values()].filter((m) => !m.finished);
  }

  #liveMembers(): LiveMember[] {
    return this.#group.members.map((m) => ({
      participantId: m.participantId,
      label: m.label,
      online: this.#conns.has(m.participantId),
      finished: this.#members.get(m.participantId)?.finished ?? true,
    }));
  }

  #liveGroup(you: string): LiveGroup {
    return {
      id: this.id,
      code: this.#group.code,
      you,
      members: this.#liveMembers(),
      position: this.#group.position,
      driverId: this.#group.driverId,
      chat: this.#condition.collaboration.chat,
      solved: this.#group.solved,
    };
  }

  #broadcastMembers(): void {
    const message = {
      type: 'members',
      members: this.#liveMembers(),
      driverId: this.#group.driverId,
    } as const;
    for (const conn of this.#conns.values()) conn.send(message);
  }

  #presence(member: Member, state: 'online' | 'offline'): void {
    this.#write([memberEvent(member, this.id, 'group.presence', { state }, this.#deps.now())]);
  }

  #touch(conn: Connection): void {
    const now = this.#deps.now();
    if (now.getTime() - conn.lastTouch < TOUCH_EVERY_MS) return;
    conn.lastTouch = now.getTime();
    void this.#deps.c.sessions
      .updateOne({ _id: conn.sessionId, status: 'active' }, { $set: { lastSeenAt: now } })
      .catch((error: unknown) => {
        this.#deps.log('could not update lastSeenAt', error);
      });
  }

  /** Stores events in order; duplicates (a message sent twice) are skipped. */
  #write(docs: EventDoc[]): void {
    if (docs.length === 0) return;
    this.#writes = this.#writes.then(async () => {
      try {
        await this.#deps.c.events.insertMany(docs, { ordered: false });
      } catch (error) {
        const duplicatesOnly =
          error instanceof MongoBulkWriteError &&
          [error.writeErrors].flat().every((e) => e.code === 11000);
        if (!duplicatesOnly)
          this.#deps.log(`could not store events of group ${this.#group.code}`, error);
      }
    });
  }

  #recorded(edit: RecordedEdit): void {
    const member = this.#members.get(edit.authorId);
    if (!member) return;
    const now = this.#deps.now();
    this.#write([
      memberEvent(
        member,
        this.id,
        'code.edit',
        { taskId: edit.taskId, docVersion: edit.docVersion, changes: edit.changes },
        now,
      ),
    ]);
    if (this.#closed || edit.inserted === 0) return;
    const at = now.getTime();
    const windowMs = this.#config.turnTaking.windowSec * 1000;
    this.#typed = [
      ...this.#typed.filter((t) => at - t.at <= windowMs),
      { at, participantId: edit.authorId, chars: edit.inserted },
    ];
    const decision = turnTaking(
      this.#config,
      this.#memory,
      this.#typed,
      this.#activeMembers().map((m) => m.participantId),
      at,
      this.#language,
    );
    if (decision) this.#trigger(decision, {});
  }

  #tick(): void {
    const now = this.#deps.now().getTime();
    const elapsed = Math.max(0, now - this.#lastTick);
    this.#lastTick = now;
    // Roles swap after the condition's minutes of time with someone connected.
    if (this.#config.roleSwap.on && this.#conns.size > 0 && this.#group.endedAt === null) {
      this.#connectedMs += elapsed;
      if (roleSwapDue(this.#config, this.#connectedMs)) this.#swapRoles(false);
    }
    this.#recorder.tick(now);
    if (this.#dirty && now - this.#lastSave >= SAVE_EVERY_MS) void this.#save();
    if (now - this.#lastSnapshot >= SNAPSHOT_EVERY_MS) {
      this.#lastSnapshot = now;
      this.#intervalSnapshots();
    }
  }

  async #save(): Promise<void> {
    if (!this.#dirty) return;
    this.#dirty = false;
    this.#lastSave = this.#deps.now().getTime();
    try {
      await this.#deps.c.groupDocs.updateOne(
        { _id: this.id },
        {
          $set: {
            state: new Binary(Y.encodeStateAsUpdate(this.#doc)),
            versions: Object.fromEntries(this.#recorder.versions),
            updatedAt: this.#deps.now(),
          },
          $setOnInsert: { studyId: this.#group.studyId },
        },
        { upsert: true },
      );
    } catch (error) {
      this.#dirty = true;
      this.#deps.log(`could not save the document of group ${this.#group.code}`, error);
    }
  }

  /** Every 30 s, a snapshot of each task whose shared code changed, in each member's session. */
  #intervalSnapshots(): void {
    this.#recorder.flush();
    const now = this.#deps.now();
    const members = this.#activeMembers();
    for (const taskId of this.#taskIds) {
      const version = this.#recorder.version(taskId);
      if (version === (this.#snapshotVersion.get(taskId) ?? 0)) continue;
      this.#snapshotVersion.set(taskId, version);
      const code = this.#doc.getText(taskTextName(taskId)).toJSON();
      if (code.length > CODE_LIMIT) continue;
      this.#write(
        members.map((m) =>
          memberEvent(
            m,
            this.id,
            'code.snapshot',
            { taskId, docVersion: version, reason: 'interval', code },
            now,
          ),
        ),
      );
    }
  }

  #chatSend(conn: Connection, message: Extract<LiveClientMessage, { type: 'chat.send' }>): void {
    const member = this.#members.get(conn.participantId);
    if (!member || !this.#condition.collaboration.chat) return;
    if (!this.#taskIds.includes(message.taskId)) return;
    if (this.#chat.some((line) => line.messageId === message.messageId)) return;
    const now = this.#deps.now();
    if (!conn.allowChat(now.getTime())) return;
    const payload = { messageId: message.messageId, taskId: message.taskId, text: message.text };
    this.#write([memberEvent(member, this.id, 'chat.message', payload, now, message.messageId)]);
    const line: ChatLine = {
      ...payload,
      participantId: member.participantId,
      at: now.toISOString(),
    };
    this.#chat.push(line);
    for (const other of this.#conns.values()) other.send({ type: 'chat', lines: [line] });
  }

  /**
   * A member asks to run. Explain-before-run decides first: where it is shown, the group gets the
   * prompt and the run waits until the member confirms with "Run now". Then the edits so far are
   * recorded, so the run's version is exact.
   */
  #runRequest(conn: Connection, runId: string, taskId: string, confirmed: boolean): void {
    if (!this.#taskIds.includes(taskId)) return;
    if (!confirmed) {
      const decision = explainBeforeRun(
        this.#config,
        this.#memory,
        this.#deps.now().getTime(),
        this.#language,
      );
      this.#trigger(decision, { runId, by: conn.participantId });
      if (decision.outcome === 'delivered') return;
    }
    this.#recorder.flush();
    conn.send({ type: 'run.allowed', runId, docVersion: this.#recorder.version(taskId) });
  }

  /** Hands the driver's role to the next member still working. */
  #swapRoles(driverFinished: boolean): void {
    this.#connectedMs = 0;
    const order = this.#activeMembers().map((m) => m.participantId);
    // A member working on alone keeps no roles to swap, unless the driver just finished.
    if (order.length < (driverFinished ? 1 : 2)) return;
    const driverId = nextDriver(order, this.#group.driverId);
    if (driverId === null) return;
    this.#group.driverId = driverId;
    void this.#deps.c.groups
      .updateOne({ _id: this.id }, { $set: { driverId } })
      .catch((error: unknown) => {
        this.#deps.log('could not record the driver', error);
      });
    this.#broadcastMembers();
    this.#trigger(
      {
        script: 'role_swap',
        outcome: 'delivered',
        reason: scriptReason('role_swap', this.#config, { driverFinished }, this.#language),
      },
      { driverId },
    );
  }

  /**
   * A script fired: the trigger goes into every working member's session, with one triggerId,
   * and a delivered one reaches the connected members as a prompt.
   */
  #trigger(
    decision: ScriptDecision,
    extra: { driverId?: string; runId?: string; by?: string; first?: boolean },
  ): void {
    const now = this.#deps.now();
    const taskId = this.#taskIds[this.#group.position] ?? this.#taskIds[0];
    if (taskId === undefined) return;
    const triggerId = newId(now.getTime());
    const payload: PayloadOf<'script.trigger'> = {
      triggerId,
      script: decision.script,
      reason: decision.reason,
      outcome: decision.outcome,
      taskId,
      ...(extra.driverId !== undefined && { driverId: extra.driverId }),
      ...(extra.runId !== undefined && { runId: extra.runId }),
      ...(decision.shares && { shares: decision.shares }),
    };
    this.#write(
      this.#activeMembers().map((m) => memberEvent(m, this.id, 'script.trigger', payload, now)),
    );
    this.#memory = remember(this.#memory, decision, now.getTime());
    if (decision.outcome !== 'delivered') return;
    const prompt: GroupPrompt = {
      triggerId,
      script: decision.script,
      reason: decision.reason,
      runId: extra.runId ?? null,
      by: extra.by ?? null,
      first: extra.first ?? false,
      at: now.getTime(),
    };
    // A run's prompt belongs to that moment; the others are offered to late arrivals.
    if (prompt.script !== 'explain_before_run') this.#recent.push(prompt);
    for (const conn of this.#conns.values()) {
      conn.send({ type: 'prompt', prompt: this.#promptFor(prompt, conn.participantId) });
    }
  }

  /** A prompt worded for one member. */
  #promptFor(prompt: GroupPrompt, you: string): LivePrompt {
    const members = this.#activeMembers().map((m) => ({
      participantId: m.participantId,
      label: m.label,
    }));
    // A run's reason names who pressed Run, as this member sees them.
    const by = prompt.by === you ? 'you' : prompt.by && this.#members.get(prompt.by)?.label;
    const why =
      prompt.script === 'explain_before_run' && prompt.by !== null
        ? scriptReason('explain_before_run', this.#config, by ? { by } : {}, this.#language)
        : prompt.reason;
    return {
      triggerId: prompt.triggerId,
      script: prompt.script,
      text: scriptPromptText(
        prompt.script,
        { you, members, driverId: this.#group.driverId, first: prompt.first },
        this.#language,
      ),
      why,
      runId: prompt.runId,
      by: prompt.by,
    };
  }

  /** A member's run finished: the others see its result; a full pass solves the task for all. */
  #runResult(conn: Connection, run: SharedRun): void {
    if (!this.#taskIds.includes(run.taskId)) return;
    const solved = run.status === 'ok' && run.tests.length > 0 && run.tests.every((t) => t.passed);
    for (const other of this.#conns.values()) {
      if (other !== conn) other.send({ type: 'run.result', by: conn.participantId, run, solved });
    }
    if (solved && !this.#group.solved.includes(run.taskId)) {
      this.#group.solved.push(run.taskId);
      void this.#deps.c.groups
        .updateOne({ _id: this.id }, { $addToSet: { solved: run.taskId } })
        .catch((error: unknown) => {
          this.#deps.log('could not record a solved task', error);
        });
    }
  }

  /** A member moves the group to another task: everyone follows. */
  #taskGoto(conn: Connection, position: number): void {
    const taskId = this.#taskIds[position];
    if (taskId === undefined || position === this.#group.position) return;
    this.#recorder.flush();
    this.#recent = [];
    this.#group.position = position;
    void this.#deps.c.groups
      .updateOne({ _id: this.id }, { $set: { position } })
      .catch((error: unknown) => {
        this.#deps.log('could not record the task on screen', error);
      });
    for (const other of this.#conns.values()) {
      other.send({ type: 'task', position, by: conn.participantId });
    }
    this.#write(
      openSnapshots(
        this.#activeMembers(),
        this.id,
        taskId,
        this.#doc.getText(taskTextName(taskId)).toJSON(),
        this.#recorder.version(taskId),
        this.#deps.now(),
      ),
    );
  }
}

/**
 * Earlier triggers and the last window of typing, so a room that loads again (after a restart,
 * or once its members return) keeps the scripts' cooldowns and the typing shares.
 */
async function scriptHistory(
  c: Collections,
  sessionIds: readonly string[],
  now: Date,
): Promise<ScriptHistory> {
  const [triggers, edits] = await Promise.all([
    c.events
      .find(
        { sessionId: { $in: [...sessionIds] }, type: 'script.trigger' },
        { projection: { _id: 0, clientTs: 1, payload: 1 } },
      )
      .sort({ clientTs: 1 })
      .toArray(),
    c.events
      .find(
        {
          sessionId: { $in: [...sessionIds] },
          type: 'code.edit',
          // Enough for the longest turn-taking window a condition can have.
          serverTs: { $gte: new Date(now.getTime() - 3_600_000) },
        },
        { projection: { _id: 0, participantId: 1, clientTs: 1, payload: 1 } },
      )
      .toArray(),
  ]);
  let memory = emptyMemory();
  let rolesGiven = false;
  const seen = new Set<string>();
  for (const doc of triggers) {
    const event = doc as Pick<EventDoc, 'clientTs'> & { payload: PayloadOf<'script.trigger'> };
    if (seen.has(event.payload.triggerId)) continue;
    seen.add(event.payload.triggerId);
    if (event.payload.script === 'role_swap') rolesGiven = true;
    const { script, outcome, reason } = event.payload;
    memory = remember(memory, { script, outcome, reason }, Date.parse(event.clientTs));
  }
  const typed = edits.flatMap((doc): Typed[] => {
    const event = doc as Pick<EventDoc, 'participantId' | 'clientTs'> & {
      payload: PayloadOf<'code.edit'>;
    };
    const chars = event.payload.changes.reduce((n, change) => n + change.inserted.length, 0);
    return chars > 0
      ? [{ at: Date.parse(event.clientTs), participantId: event.participantId, chars }]
      : [];
  });
  return { memory, typed, rolesGiven };
}
