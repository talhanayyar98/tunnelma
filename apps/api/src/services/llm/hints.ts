/**
 * Generated hints in `llm` conditions (BUILD_SPEC §6.4, ADR 0015). A trigger that gives a hint
 * starts one generation in the background; its record in `generatedHints`, keyed by the hint id,
 * makes sure only one starts, also when group members poll at once. The support poll returns the
 * hint once it is written, like a scripted one.
 *
 * When the model cannot give a usable hint in time, the hint falls back: the task's next scripted
 * hint, then the condition's general hints, then the prompt version's fixed neutral hint. Every
 * request is stored as an llm.call event in each member's session.
 */
import { createHash } from 'node:crypto';

import type { HintFallback, LlmSettings, PayloadOf } from '@tunnelma/shared';
import { ClientEvent, idFromBytes, newId, SCHEMA_VERSION } from '@tunnelma/shared';

import type { AppContext } from '../../context';
import type { ConditionDoc, EventDoc, GeneratedHintDoc, SessionDoc, StudyDoc } from '../../db';
import { isDuplicateKey } from '../../db';
import { toEventDoc } from '../../db/mappers';
import { hintAt } from '../support/rules';
import type { HintContext, LatestProblem } from './prompt';
import type { Audience } from './prompts';
import { promptOf, systemSha256 } from './prompts';
import { recordUsage, tokensUsed } from './usage';
import type { CallRecord } from './write';
import { writeHint } from './write';

/** The sessions a hint belongs to, on one time axis (as the support engine reads them). */
export interface HintScope {
  key: Pick<SessionDoc, '_id' | 'startedAt'>;
  sessions: SessionDoc[];
  shift: (sessionId: string) => number;
}

export interface HintJob {
  hintId: string;
  triggerId: string;
  taskId: string;
  rule: GeneratedHintDoc['rule'];
  /** Scope time when the rule fired. */
  at: number;
  /** The n-th hint given on the task. */
  hintIndex: number;
}

/** A pending hint older than this, from its time limit, was cut off by a restart. */
const INTERRUPTED_AFTER_MS = 60_000;

const digest = (text: string): Uint8Array => createHash('sha256').update(text).digest();

const audienceOf = (scope: HintScope): Audience =>
  scope.sessions.length === 1 && scope.key._id === scope.sessions[0]?._id ? 'solo' : 'group';

/**
 * Starts writing a hint, unless it is already being written or done. Returns at once; the poll
 * returns the hint when it is ready.
 */
export async function startGeneratedHint(
  ctx: AppContext,
  study: StudyDoc,
  condition: ConditionDoc,
  scope: HintScope,
  job: HintJob,
): Promise<void> {
  const members = scope.sessions.filter((s) => s.status === 'active');
  const doc: GeneratedHintDoc = {
    _id: job.hintId,
    triggerId: job.triggerId,
    studyId: study._id,
    scopeId: scope.key._id,
    members: members.map((s) => ({ sessionId: s._id, participantId: s.participantId })),
    taskId: job.taskId,
    rule: job.rule,
    hintIndex: job.hintIndex,
    at: job.at,
    triggeredAt: new Date(scope.key.startedAt.getTime() + job.at),
    status: 'pending',
    kind: null,
    text: null,
    fallback: null,
    callIds: [],
    createdAt: ctx.now(),
    doneAt: null,
    synthetic: scope.sessions.some((s) => s.synthetic),
  };
  try {
    await ctx.c.generatedHints.insertOne(doc);
  } catch (error) {
    if (isDuplicateKey(error)) return;
    throw error;
  }
  ctx.background.run(`writing hint ${job.hintId}`, async () => {
    try {
      await writeAndStore(ctx, study, condition, scope, doc);
    } catch (error) {
      // Whatever went wrong, the student still gets a hint.
      await finish(ctx, study, condition, scope, doc, { fallback: 'error', calls: [] });
      throw error;
    }
  });
}

/** A pending hint whose writing was cut off (the API restarted) gets its fallback now. */
export async function finishInterrupted(
  ctx: AppContext,
  study: StudyDoc,
  condition: ConditionDoc,
  scope: HintScope,
  doc: GeneratedHintDoc,
): Promise<GeneratedHintDoc | null> {
  const limit = (study.llm?.timeoutSec ?? 60) * 1_000 + INTERRUPTED_AFTER_MS;
  if (doc.status !== 'pending' || ctx.now().getTime() - doc.createdAt.getTime() < limit) {
    return null;
  }
  return finish(ctx, study, condition, scope, doc, { fallback: 'interrupted', calls: [] });
}

type Outcome =
  { text: string; calls: CallRecord[] } | { fallback: HintFallback; calls: CallRecord[] };

async function writeAndStore(
  ctx: AppContext,
  study: StudyDoc,
  condition: ConditionDoc,
  scope: HintScope,
  doc: GeneratedHintDoc,
): Promise<void> {
  const settings = study.llm;
  const provider = settings ? ctx.llm[settings.provider] : undefined;
  let outcome: Outcome;
  if (!settings || !provider) outcome = { fallback: 'not_configured', calls: [] };
  else if (settings.paused) outcome = { fallback: 'paused', calls: [] };
  else if (
    settings.tokenBudget !== null &&
    (await tokensUsed(ctx, study._id)) >= settings.tokenBudget
  ) {
    outcome = { fallback: 'budget', calls: [] };
  } else {
    const { context, solution } = await hintContext(ctx, scope, doc);
    outcome = await writeHint(
      { provider, now: () => new Date(), newId: () => newId() },
      {
        settings,
        audience: audienceOf(scope),
        context,
        check: { solution, code: context.code },
      },
    );
    await storeCalls(ctx, settings, scope, doc, outcome.calls);
  }
  await finish(ctx, study, condition, scope, doc, outcome);
}

/** Marks the hint done, with the generated text or its fallback, and counts it. */
async function finish(
  ctx: AppContext,
  study: StudyDoc,
  condition: ConditionDoc,
  scope: HintScope,
  doc: GeneratedHintDoc,
  outcome: Outcome,
): Promise<GeneratedHintDoc | null> {
  const set: Partial<GeneratedHintDoc> = {
    status: 'done',
    callIds: outcome.calls.map((c) => c.callId),
    doneAt: ctx.now(),
  };
  if ('text' in outcome) {
    Object.assign(set, { kind: 'llm', text: outcome.text, fallback: null });
  } else {
    const scripted = await fallbackHint(ctx, study, condition, scope, doc);
    Object.assign(set, { ...scripted, fallback: outcome.fallback });
  }
  const done = await ctx.c.generatedHints.findOneAndUpdate(
    { _id: doc._id, status: 'pending' },
    { $set: set },
    { returnDocument: 'after' },
  );
  if (done) {
    await recordUsage(ctx, doc.studyId, {
      hints: 1,
      calls: outcome.calls,
      ...('fallback' in outcome && { fallback: outcome.fallback }),
    });
  }
  return done;
}

/**
 * The scripted hint in place of a generated one: the task's hints, then the condition's general
 * ones, in order of the scripted hints given on this task so far; then the fixed neutral hint.
 */
async function fallbackHint(
  ctx: AppContext,
  study: StudyDoc,
  condition: ConditionDoc,
  scope: HintScope,
  doc: GeneratedHintDoc,
): Promise<Pick<GeneratedHintDoc, 'kind' | 'text'>> {
  const session = scope.sessions[0];
  const ref = session?.tasks.find((t) => t.id === doc.taskId);
  const version = ref
    ? await ctx.c.taskVersions.findOne(
        { _id: `${ref.id}@${ref.version}` },
        { projection: { hints: 1 } },
      )
    : null;
  const own = version?.hints ?? [];
  const usedBefore = await ctx.c.generatedHints.countDocuments({
    scopeId: doc.scopeId,
    taskId: doc.taskId,
    status: 'done',
    kind: { $in: ['task', 'template'] },
    _id: { $ne: doc._id },
  });
  const next = hintAt(usedBefore + 1, own.length, condition.support.templates.length);
  const text =
    next?.kind === 'task'
      ? own[next.index - 1]
      : next?.kind === 'template'
        ? condition.support.templates[next.index - 1]
        : undefined;
  if (next && text !== undefined) return { kind: next.kind, text };
  const prompt = promptOf(study.llm?.promptVersion ?? 'hint-v1');
  return { kind: 'generic', text: prompt.generic[study.llm?.language ?? 'en'] };
}

interface Stamped<P> {
  sessionId: string;
  clientMono: number;
  payload: P;
}

/** The latest of some events on the scope's time axis. */
function newest<P>(scope: HintScope, events: Stamped<P>[]): Stamped<P> | undefined {
  return events
    .map((e) => ({ ...e, clientMono: e.clientMono + scope.shift(e.sessionId) }))
    .sort((a, b) => a.clientMono - b.clientMono)
    .at(-1);
}

/**
 * What the model is told, from the stored events: the task, the latest code, what went wrong in
 * the latest run, the rule (described neutrally) and the hints already given on the task. The
 * reference solution is read for the output check only.
 */
export async function hintContext(
  ctx: AppContext,
  scope: HintScope,
  doc: Pick<GeneratedHintDoc, '_id' | 'scopeId' | 'taskId' | 'rule'>,
): Promise<{ context: HintContext; solution: string }> {
  const ids = scope.sessions.map((s) => s._id);
  const ref = scope.sessions[0]?.tasks.find((t) => t.id === doc.taskId);
  const [version, task, snapshots, runs, earlier] = await Promise.all([
    ref ? ctx.c.taskVersions.findOne({ _id: `${ref.id}@${ref.version}` }) : null,
    ctx.c.tasks.findOne({ _id: doc.taskId }, { projection: { solution: 1 } }),
    ctx.c.events
      .find<Stamped<{ code: string }>>(
        { sessionId: { $in: ids }, type: 'code.snapshot', 'payload.taskId': doc.taskId },
        { projection: { _id: 0, sessionId: 1, clientMono: 1, 'payload.code': 1 } },
      )
      .toArray(),
    ctx.c.events
      .find<Stamped<{ runId: string; status: string }>>(
        { sessionId: { $in: ids }, type: 'code.run', 'payload.taskId': doc.taskId },
        {
          projection: {
            _id: 0,
            sessionId: 1,
            clientMono: 1,
            'payload.runId': 1,
            'payload.status': 1,
          },
        },
      )
      .toArray(),
    ctx.c.generatedHints
      .find(
        { scopeId: doc.scopeId, taskId: doc.taskId, status: 'done', _id: { $ne: doc._id } },
        { projection: { text: 1 } },
      )
      .sort({ createdAt: 1 })
      .toArray(),
  ]);
  const code = newest(scope, snapshots)?.payload.code ?? version?.starterCode ?? '';

  let latest: LatestProblem | null = null;
  const run = newest(scope, runs);
  if (run?.payload.status === 'timeout') latest = { kind: 'timeout' };
  else if (run?.payload.status === 'error') {
    const error = await ctx.c.events.findOne<{ payload: PayloadOf<'code.error'> }>(
      { sessionId: run.sessionId, type: 'code.error', 'payload.runId': run.payload.runId },
      { projection: { _id: 0, payload: 1 } },
    );
    if (error) {
      latest = {
        kind: 'error',
        errorType: error.payload.errorType,
        message: error.payload.message,
        line: error.payload.line,
      };
    }
  } else if (run) {
    const result = await ctx.c.events.findOne<{ payload: PayloadOf<'test.result'> }>(
      { sessionId: run.sessionId, type: 'test.result', 'payload.runId': run.payload.runId },
      { projection: { _id: 0, payload: 1 } },
    );
    if (result) {
      const failed = result.payload.tests.filter((t) => !t.passed);
      if (failed.length > 0) {
        latest = {
          kind: 'tests',
          failed: failed.map((t) => ({ name: t.name, message: t.message })),
        };
      }
    }
  }

  return {
    context: {
      task: { title: version?.title ?? doc.taskId, prompt: version?.prompt ?? '' },
      code,
      latest,
      rule: doc.rule,
      earlierHints: earlier.flatMap((h) => (h.text ? [h.text] : [])),
    },
    solution: task?.solution ?? '',
  };
}

/** Stores each request as an llm.call event in every member's session. */
async function storeCalls(
  ctx: AppContext,
  settings: LlmSettings,
  scope: HintScope,
  doc: GeneratedHintDoc,
  calls: CallRecord[],
): Promise<void> {
  if (calls.length === 0) return;
  const audience = audienceOf(scope);
  const promptSha256 = systemSha256(settings.promptVersion, audience);
  const solo = audience === 'solo';
  const sessions = new Map(scope.sessions.map((s) => [s._id, s]));
  const nowDate = ctx.now();
  const docs: EventDoc[] = [];
  for (const call of calls) {
    const elapsed = call.startedAt.getTime() - doc.triggeredAt.getTime();
    const payload: PayloadOf<'llm.call'> = {
      callId: call.callId,
      hintId: doc._id,
      triggerId: doc.triggerId,
      attempt: call.attempt,
      provider: settings.provider,
      model: settings.model,
      ...(call.modelVersion !== undefined && { modelVersion: call.modelVersion.slice(0, 200) }),
      promptVersion: settings.promptVersion,
      promptSha256,
      temperature: settings.temperature,
      prompt: call.prompt.slice(0, 30_000),
      ...(call.reply !== undefined && { reply: call.reply.slice(0, 20_000) }),
      ...(call.check !== undefined && { check: call.check }),
      latencyMs: Math.max(0, call.latencyMs),
      ...(call.inputTokens !== undefined && { inputTokens: call.inputTokens }),
      ...(call.outputTokens !== undefined && { outputTokens: call.outputTokens }),
      ...(call.error !== undefined && { error: call.error }),
    };
    for (const member of doc.members) {
      const session = sessions.get(member.sessionId);
      if (!session) continue;
      const event = ClientEvent.parse({
        eventId: solo
          ? call.callId
          : idFromBytes(call.startedAt.getTime(), digest(`${call.callId}:${member.sessionId}`)),
        schemaVersion: SCHEMA_VERSION,
        studyId: session.studyId,
        sessionId: session._id,
        participantId: session.participantId,
        ...(session.groupId && { groupId: session.groupId }),
        clientTs: call.startedAt.toISOString(),
        clientMono: Math.max(0, doc.at + Math.max(0, elapsed) - scope.shift(session._id)),
        type: 'llm.call',
        payload,
      });
      docs.push(toEventDoc(event, nowDate, session.synthetic, 'server'));
    }
  }
  if (docs.length > 0) await ctx.c.events.insertMany(docs, { ordered: false });
}
