/**
 * Messages on the live connection of a group session (ADR 0013). Binary frames carry Yjs
 * (document sync and cursors); text frames carry the JSON messages below, checked on both sides.
 */
import { z } from 'zod';

import { CHAT_MESSAGE_LIMIT } from './events/group';
import { GroupCode, MemberLabel, ScriptKind } from './groups';
import { Id, IsoDateTime } from './ids';
import { RUN_OUTPUT_LIMIT } from './limits';
import { TaskId } from './tasks';

export const LIVE_PATH = '/api/live';

/** The first message must arrive within this time. */
export const LIVE_HELLO_TIMEOUT_MS = 5_000;

/** The server pings this often and closes a connection that missed the previous ping. */
export const LIVE_PING_INTERVAL_MS = 15_000;

/** Largest message either side sends. */
export const LIVE_MAX_MESSAGE_BYTES = 1024 * 1024;

/** Close codes of the server. Only `retry` ones are worth reconnecting after. */
export const LIVE_CLOSE = {
  /** The first message was not a valid hello. */
  badHello: 4400,
  /** The token is unknown, or the session is not the participant's. */
  unknownParticipant: 4401,
  /** The session is not in a group condition. */
  notGroupSession: 4403,
  /** No hello in time: retry. */
  helloTimeout: 4408,
  /** The session has ended. */
  sessionEnded: 4409,
  /** The participant withdrew. */
  withdrawn: 4410,
  /** The same session connected again, from another tab or after a reload. */
  replaced: 4411,
  /** A message that is not valid, or too many of them. */
  badMessage: 4422,
} as const;

/** Close codes after which the browser reconnects (with backoff). Others are final. */
export function shouldReconnect(code: number): boolean {
  return code === LIVE_CLOSE.helloTimeout || code < 4000;
}

/** A run's result as the other members see it. */
export const SharedRun = z.object({
  runId: Id,
  taskId: TaskId,
  status: z.enum(['ok', 'error', 'timeout']),
  durationMs: z.number().min(0),
  stdout: z.string().max(RUN_OUTPUT_LIMIT),
  stderr: z.string().max(RUN_OUTPUT_LIMIT),
  error: z
    .object({
      type: z.string().max(100),
      message: z.string().max(2_000),
      line: z.number().int().nullable(),
    })
    .nullable(),
  tests: z
    .array(
      z.object({
        name: z.string().max(200),
        passed: z.boolean(),
        message: z.string().max(1_000).optional(),
      }),
    )
    .max(100),
});
export type SharedRun = z.infer<typeof SharedRun>;

// Browser to server

export const LiveClientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), token: z.string().min(32).max(200), sessionId: Id }),
  /** Start on my own, once the wait limit has passed. */
  z.object({ type: z.literal('alone') }),
  z.object({
    type: z.literal('chat.send'),
    messageId: Id,
    taskId: TaskId,
    text: z.string().trim().min(1).max(CHAT_MESSAGE_LIMIT),
  }),
  /** May this run start? `confirmed` after "Run now" on an explain-before-run prompt. */
  z.object({
    type: z.literal('run.request'),
    runId: Id,
    taskId: TaskId,
    confirmed: z.boolean(),
  }),
  z.object({ type: z.literal('run.result'), run: SharedRun }),
  /** Move the group to another task (index into the session's tasks). */
  z.object({ type: z.literal('task.goto'), position: z.number().int().min(0).max(49) }),
]);
export type LiveClientMessage = z.infer<typeof LiveClientMessage>;

// Server to browser

export const LiveMember = z.object({
  participantId: Id,
  label: MemberLabel,
  online: z.boolean(),
  /** True once the member has ended their session. */
  finished: z.boolean(),
});
export type LiveMember = z.infer<typeof LiveMember>;

export const LiveGroup = z.object({
  id: Id,
  code: GroupCode,
  /** The participant this connection belongs to. */
  you: Id,
  members: z.array(LiveMember),
  /** Index of the task on screen. */
  position: z.number().int().min(0),
  /** The driver, when the condition has roles; empty otherwise. */
  driverId: Id.nullable(),
  chat: z.boolean(),
  /** Tasks solved by the group. */
  solved: z.array(TaskId),
});
export type LiveGroup = z.infer<typeof LiveGroup>;

export const ChatLine = z.object({
  messageId: Id,
  participantId: Id,
  taskId: TaskId,
  text: z.string(),
  at: IsoDateTime,
});
export type ChatLine = z.infer<typeof ChatLine>;

export const LivePrompt = z.object({
  triggerId: Id,
  script: ScriptKind,
  text: z.string(),
  why: z.string(),
  /** explain_before_run: the run that waits for "Run now", and who asked for it. */
  runId: Id.nullable(),
  by: Id.nullable(),
});
export type LivePrompt = z.infer<typeof LivePrompt>;

export const LiveServerMessage = z.discriminatedUnion('type', [
  /** In the waiting room: how many are there of how many needed. */
  z.object({
    type: z.literal('waiting'),
    waiting: z.number().int().min(1),
    size: z.number().int().min(2),
    since: IsoDateTime,
    /** When "Start on my own" becomes possible; empty if never. */
    aloneFrom: IsoDateTime.nullable(),
    /** The server's time when it sent this, so the browser can allow for its own clock. */
    now: IsoDateTime,
  }),
  /** The participant works without a group from now on. */
  z.object({ type: z.literal('alone') }),
  /** The group, on forming and on every (re)connection. */
  z.object({ type: z.literal('group'), group: LiveGroup }),
  z.object({
    type: z.literal('members'),
    members: z.array(LiveMember),
    driverId: Id.nullable(),
  }),
  /** Chat lines: the history on connecting, then each new one. */
  z.object({ type: z.literal('chat'), lines: z.array(ChatLine) }),
  /** The run may start. `docVersion`: the shared code's version at this moment. */
  z.object({ type: z.literal('run.allowed'), runId: Id, docVersion: z.number().int().min(0) }),
  z.object({ type: z.literal('prompt'), prompt: LivePrompt }),
  z.object({ type: z.literal('run.result'), by: Id, run: SharedRun, solved: z.boolean() }),
  z.object({ type: z.literal('task'), position: z.number().int().min(0), by: Id }),
]);
export type LiveServerMessage = z.infer<typeof LiveServerMessage>;
