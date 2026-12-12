/**
 * The support poll: the browser asks every few seconds while the tasks are on screen, in every
 * condition. The rules run on the session's stored events; each trigger is stored as a
 * `support.trigger` event, and the hints given are sent until the browser reports them shown.
 * Hints stay on the server until then, so students cannot read them ahead.
 */
import { createHash } from 'node:crypto';

import type { PayloadOf, SupportPollResponse } from '@tunnelma/shared';
import { ClientEvent, idFromBytes, SCHEMA_VERSION } from '@tunnelma/shared';
import type { WriteError } from 'mongodb';
import { MongoBulkWriteError } from 'mongodb';

import type { AppContext } from '../../context';
import type { EventDoc, ParticipantDoc, SessionDoc } from '../../db';
import { toEventDoc } from '../../db/mappers';
import { HttpError } from '../../http';
import type { RuleEvent } from './rules';
import { evaluate, hintAt, RULE_EVENT_TYPES } from './rules';

const digest = (text: string): Uint8Array => createHash('sha256').update(text).digest();

/**
 * Ids of a trigger and of the hint it gives: the same for the same session, rule and moment, so
 * two polls that decide the same trigger store it once.
 */
export function triggerIds(
  session: Pick<SessionDoc, '_id' | 'startedAt'>,
  rule: string,
  at: number,
): { triggerId: string; hintId: string } {
  const ms = session.startedAt.getTime() + Math.round(at);
  const triggerId = idFromBytes(ms, digest(`${session._id}:${rule}:${String(at)}`));
  return { triggerId, hintId: idFromBytes(ms, digest(`${triggerId}:hint`)) };
}

type TriggerEvent = Pick<EventDoc, 'clientMono'> & {
  type: 'support.trigger';
  payload: PayloadOf<'support.trigger'>;
};

const FIELDS = {
  _id: 0,
  type: 1,
  clientMono: 1,
  'payload.taskId': 1,
  'payload.runId': 1,
  'payload.status': 1,
  'payload.passed': 1,
  'payload.total': 1,
  'payload.outcome': 1,
  'payload.itemId': 1,
};

/** Stores events the server made; those already stored by an earlier poll are skipped. */
async function insertOnce(ctx: AppContext, docs: EventDoc[]): Promise<void> {
  if (docs.length === 0) return;
  try {
    await ctx.c.events.insertMany(docs, { ordered: false });
  } catch (error) {
    if (!(error instanceof MongoBulkWriteError)) throw error;
    const writeErrors: WriteError[] = [error.writeErrors as WriteError | WriteError[]].flat();
    if (writeErrors.some((e) => e.code !== 11000)) throw error;
  }
}

export async function pollSupport(
  ctx: AppContext,
  participant: ParticipantDoc,
  sessionId: string,
  sessionMs: number,
): Promise<SupportPollResponse> {
  const session = await ctx.c.sessions.findOne({ _id: sessionId, participantId: participant._id });
  if (!session) throw new HttpError(404, 'not_found', 'No such session.');
  if (session.status !== 'active') {
    throw new HttpError(409, 'session_ended', 'This session has ended.');
  }
  const open = await ctx.c.events
    .find<{ clientMono: number; payload: { taskId: string } }>(
      { sessionId, type: 'task.open', clientMono: { $lte: sessionMs } },
      { projection: { _id: 0, clientMono: 1, 'payload.taskId': 1 } },
    )
    .sort({ clientMono: -1 })
    .limit(1)
    .next();
  if (!open) return { hints: [] };
  const taskId = open.payload.taskId;

  const [condition, study, segment, stored, shown, versions] = await Promise.all([
    ctx.c.conditions.findOne({ _id: session.conditionId }),
    ctx.c.studies.findOne({ _id: session.studyId }, { projection: { checkins: 1 } }),
    ctx.c.events
      .find<RuleEvent>(
        {
          sessionId,
          type: { $in: RULE_EVENT_TYPES.filter((t) => t !== 'support.trigger') },
          clientMono: { $gte: open.clientMono, $lte: sessionMs },
        },
        { projection: FIELDS },
      )
      .toArray(),
    ctx.c.events
      .find<TriggerEvent>(
        { sessionId, type: 'support.trigger' },
        { projection: { _id: 0, type: 1, clientMono: 1, payload: 1 } },
      )
      .toArray(),
    ctx.c.events.distinct('payload.hintId', { sessionId, type: 'hint.shown' }),
    ctx.c.taskVersions
      .find(
        { _id: { $in: session.tasks.map((t) => `${t.id}@${t.version}`) } },
        { projection: { taskId: 1, hints: 1 } },
      )
      .toArray(),
  ]);
  if (!condition || !study) throw new Error(`Session ${sessionId} has no condition or study.`);
  const hintsOf = (id: string): readonly string[] =>
    versions.find((v) => v.taskId === id)?.hints ?? [];
  const labels = new Map(study.checkins.items.map((item) => [item.id, item.label]));

  const decided = evaluate({
    support: condition.support,
    events: [...segment, ...stored],
    now: sessionMs,
    taskHints: (id) => hintsOf(id).length,
    answerLabel: (id) => labels.get(id) ?? id,
  });

  const now = ctx.now();
  const made = decided.map((t): { doc: EventDoc; event: TriggerEvent } => {
    const { triggerId, hintId } = triggerIds(session, t.rule, t.at);
    const event = ClientEvent.parse({
      eventId: triggerId,
      schemaVersion: SCHEMA_VERSION,
      studyId: session.studyId,
      sessionId,
      participantId: participant._id,
      ...(session.groupId && { groupId: session.groupId }),
      // The participant's time when the rule fired, as far as the server can tell.
      clientTs: new Date(now.getTime() - Math.max(0, sessionMs - t.at)).toISOString(),
      clientMono: t.at,
      type: 'support.trigger',
      payload: {
        triggerId,
        rule: t.rule,
        reason: t.reason,
        taskId: t.taskId,
        outcome: t.outcome,
        ...(t.outcome === 'delivered' && { hintId }),
      },
    });
    if (event.type !== 'support.trigger') throw new Error('Not a support.trigger event.');
    return { doc: toEventDoc(event, now, session.synthetic, 'server'), event };
  });
  await insertOnce(
    ctx,
    made.map((m) => m.doc),
  );

  // Hints given on this task and not shown yet. The n-th hint given on a task is its n-th hint.
  const given = [...stored, ...made.map((m) => m.event)]
    .filter((e) => e.payload.taskId === taskId && e.payload.outcome === 'delivered')
    .sort((a, b) => a.clientMono - b.clientMono);
  const seen = new Set(shown);
  const own = hintsOf(taskId);
  const hints: SupportPollResponse['hints'] = [];
  for (const [i, e] of given.entries()) {
    const { hintId, triggerId, reason } = e.payload;
    const ref = hintAt(i + 1, own.length, condition.support.templates.length);
    if (!hintId || seen.has(hintId) || !ref) continue;
    const text =
      ref.kind === 'task' ? own[ref.index - 1] : condition.support.templates[ref.index - 1];
    if (text === undefined) continue;
    hints.push({
      hintId,
      triggerId,
      taskId,
      kind: ref.kind,
      hintIndex: ref.index,
      text,
      why: reason,
    });
  }
  return { hints };
}
