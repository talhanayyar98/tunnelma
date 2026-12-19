/**
 * The support poll: the browser asks every few seconds while the tasks are on screen, in every
 * condition. In studies that estimate states, the poll first makes the minute's estimate
 * (services/ml/estimates.ts). The rules then run on the session's stored events (in a group, every
 * member's); each trigger is stored as a `support.trigger` event, and the hints given are sent
 * until the browser reports them shown. Hints stay on the server until then, so students cannot
 * read them ahead.
 */
import { createHash } from 'node:crypto';

import type { EstimateSignal, PayloadOf, Signals, SupportPollResponse } from '@tunnelma/shared';
import { ClientEvent, idFromBytes, modelMode, SCHEMA_VERSION } from '@tunnelma/shared';
import type { WriteError } from 'mongodb';
import { MongoBulkWriteError } from 'mongodb';

import type { AppContext } from '../../context';
import type { EventDoc, ParticipantDoc, SessionDoc } from '../../db';
import { toEventDoc } from '../../db/mappers';
import { HttpError } from '../../http';
import { finishInterrupted, startGeneratedHint } from '../llm/hints';
import { estimateMinute } from '../ml/estimates';
import type { RuleEvent } from './rules';
import { evaluate, hintAt, RULE_EVENT_TYPES } from './rules';

const digest = (text: string): Uint8Array => createHash('sha256').update(text).digest();

/**
 * Ids of a trigger and of the hint it gives: the same for the same session (or group, with its
 * formation as the start), rule and moment, so two polls that decide the same trigger store it
 * once.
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
  'payload.state': 1,
  'payload.probability': 1,
};

/** Signals a lab model's estimates also use, named for the estimate rule's reason. */
function estimateSignals(study: {
  estimation: { model: string } | null;
  signals: Signals;
}): EstimateSignal[] {
  if (!study.estimation || modelMode(study.estimation.model) !== 'lab') return [];
  return [
    ...(study.signals.face ? (['camera'] as const) : []),
    ...(study.signals.mouse ? (['mouse'] as const) : []),
  ];
}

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

/**
 * The sessions whose events the rules read, and the time axis they are read on. Solo: the session
 * itself, from its start. In a group, every member's session, from the moment the group formed:
 * the rules see the whole group's runs, edits and check-in answers, and the limits count the
 * group's triggers.
 */
interface Scope {
  /** For trigger ids: the session, or the group as one. */
  key: Pick<SessionDoc, '_id' | 'startedAt'>;
  sessions: SessionDoc[];
  /** Added to a session's clientMono to put it on the scope's axis. */
  shift: (sessionId: string) => number;
}

async function scopeOf(ctx: AppContext, session: SessionDoc): Promise<Scope> {
  const group = session.groupId ? await ctx.c.groups.findOne({ _id: session.groupId }) : null;
  if (!group) return { key: session, sessions: [session], shift: () => 0 };
  const members = await ctx.c.sessions
    .find({ _id: { $in: group.members.map((m) => m.sessionId) } })
    .toArray();
  const base = group.formedAt.getTime();
  const shifts = new Map(members.map((m) => [m._id, m.startedAt.getTime() - base]));
  return {
    key: { _id: group._id, startedAt: group.formedAt },
    sessions: members,
    shift: (id) => shifts.get(id) ?? 0,
  };
}

/** Id of a trigger's event in one member's session; the trigger's own id in a solo session. */
function eventIdOf(triggerId: string, scope: Scope, member: SessionDoc, ms: number): string {
  return scope.sessions.length === 1 && scope.key._id === member._id
    ? triggerId
    : idFromBytes(ms, digest(`${triggerId}:${member._id}`));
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
  const scope = await scopeOf(ctx, session);
  const ids = scope.sessions.map((s) => s._id);
  // Session time now, on the scope's axis.
  const now = sessionMs + scope.shift(sessionId);
  const onAxis = <T extends { sessionId: string; clientMono: number }>(e: T): T => ({
    ...e,
    clientMono: e.clientMono + scope.shift(e.sessionId),
  });

  const opens = await ctx.c.events
    .find<{ sessionId: string; clientMono: number; payload: { taskId: string } }>(
      { sessionId: { $in: ids }, type: 'task.open' },
      { projection: { _id: 0, sessionId: 1, clientMono: 1, 'payload.taskId': 1 } },
    )
    .toArray();
  const open = opens
    .map(onAxis)
    .filter((e) => e.clientMono <= now)
    .sort((a, b) => a.clientMono - b.clientMono)
    .at(-1);
  if (!open) return { hints: [] };
  const taskId = open.payload.taskId;

  const [condition, study, segment, storedDocs, shown, versions] = await Promise.all([
    ctx.c.conditions.findOne({ _id: session.conditionId }),
    ctx.c.studies.findOne({ _id: session.studyId }),
    ctx.c.events
      .find<RuleEvent & { sessionId: string }>(
        {
          type: { $in: RULE_EVENT_TYPES.filter((t) => t !== 'support.trigger') },
          $or: scope.sessions.map((s) => ({
            sessionId: s._id,
            clientMono: {
              $gte: open.clientMono - scope.shift(s._id),
              $lte: now - scope.shift(s._id),
            },
          })),
        },
        { projection: { ...FIELDS, sessionId: 1 } },
      )
      .toArray(),
    ctx.c.events
      .find<TriggerEvent & { sessionId: string }>(
        { sessionId: { $in: ids }, type: 'support.trigger' },
        { projection: { _id: 0, type: 1, sessionId: 1, clientMono: 1, payload: 1 } },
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
  // In a group each trigger is stored once per member: the rules count it once.
  const seenTriggers = new Set<string>();
  const stored = storedDocs.map(onAxis).filter((e) => {
    if (seenTriggers.has(e.payload.triggerId)) return false;
    seenTriggers.add(e.payload.triggerId);
    return true;
  });

  const estimate = await estimateMinute(ctx, {
    study,
    session,
    members: scope.sessions,
    sessionMs,
    taskId,
  });
  const decided = evaluate({
    support: condition.support,
    events: [
      ...segment.map(onAxis),
      ...(estimate ? [onAxis({ ...estimate, sessionId })] : []),
      ...stored,
    ],
    now,
    taskHints: (id) => hintsOf(id).length,
    answerLabel: (id) => labels.get(id) ?? id,
    estimateSignals: estimateSignals(study),
    language: study.language,
  });

  const nowDate = ctx.now();
  // The trigger goes into the session of every member still working.
  const members = scope.sessions.filter((s) => s.status === 'active');
  const made = decided.map((t): { docs: EventDoc[]; event: TriggerEvent } => {
    const { triggerId, hintId } = triggerIds(scope.key, t.rule, t.at);
    const payload: PayloadOf<'support.trigger'> = {
      triggerId,
      rule: t.rule,
      reason: t.reason,
      taskId: t.taskId,
      outcome: t.outcome,
      ...(t.outcome === 'delivered' && { hintId }),
    };
    const docs = members.map((member) => {
      const event = ClientEvent.parse({
        eventId: eventIdOf(triggerId, scope, member, scope.key.startedAt.getTime() + t.at),
        schemaVersion: SCHEMA_VERSION,
        studyId: member.studyId,
        sessionId: member._id,
        participantId: member.participantId,
        ...(member.groupId && { groupId: member.groupId }),
        // The participant's time when the rule fired, as far as the server can tell.
        clientTs: new Date(nowDate.getTime() - Math.max(0, now - t.at)).toISOString(),
        clientMono: Math.max(0, t.at - scope.shift(member._id)),
        type: 'support.trigger',
        payload,
      });
      return toEventDoc(event, nowDate, member.synthetic, 'server');
    });
    return { docs, event: { type: 'support.trigger', clientMono: t.at, payload } };
  });
  await insertOnce(
    ctx,
    made.flatMap((m) => m.docs),
  );

  // Hints given on this task and not shown yet in this session. The n-th hint given on a task is
  // its n-th hint.
  const given = [...stored, ...made.map((m) => m.event)]
    .filter((e) => e.payload.taskId === taskId && e.payload.outcome === 'delivered')
    .sort((a, b) => a.clientMono - b.clientMono);
  const seen = new Set(shown);
  const own = hintsOf(taskId);
  const hints: SupportPollResponse['hints'] = [];
  if (condition.support.type === 'llm') {
    // Generated hints: written in the background; given once done.
    const unseen = given.flatMap((e, i) =>
      e.payload.hintId && !seen.has(e.payload.hintId) ? [{ e, i, hintId: e.payload.hintId }] : [],
    );
    const docs = await ctx.c.generatedHints
      .find({ _id: { $in: unseen.map((u) => u.hintId) } })
      .toArray();
    const byId = new Map(docs.map((d) => [d._id, d]));
    for (const { e, i, hintId } of unseen) {
      let doc = byId.get(hintId) ?? null;
      if (!doc) {
        await startGeneratedHint(ctx, study, condition, scope, {
          hintId,
          triggerId: e.payload.triggerId,
          taskId,
          rule: e.payload.rule,
          at: e.clientMono,
          hintIndex: i + 1,
        });
        continue;
      }
      if (doc.status === 'pending')
        doc = await finishInterrupted(ctx, study, condition, scope, doc);
      if (doc?.status !== 'done' || !doc.kind || doc.text === null) continue;
      hints.push({
        hintId,
        triggerId: e.payload.triggerId,
        taskId,
        kind: doc.kind,
        hintIndex: doc.hintIndex,
        text: doc.text,
        why: e.payload.reason,
        ...(doc.fallback && { fallback: doc.fallback }),
      });
    }
    return { hints };
  }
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
