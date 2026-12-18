import type {
  EventType,
  GroupMemberRow,
  GroupRow,
  HintRow,
  PayloadOf,
  QuestionnaireAnswerRow,
  QuestionnaireItem,
  QuestionnaireItemRow,
  QuestionnaireScoreRow,
  ScheduleRow,
  SessionSummaryRow,
  StoredEvent,
} from '@tunnelma/shared';
import { scoreResponse } from '@tunnelma/shared';

import type { AppContext } from '../context';
import type {
  ConditionDoc,
  GroupDoc,
  ParticipantDoc,
  QuestionnaireDoc,
  SessionDoc,
  StudyDoc,
} from '../db';
import { toEvent } from '../db/mappers';
import type { StatEvent } from '../services/group-stats';
import { groupSummary } from '../services/group-stats';

/** The study's data, without that of participants who withdrew. */
export interface ExportScope {
  studyId: string;
  participantId: { $nin: string[] };
}

type Counts = Pick<
  SessionSummaryRow,
  | 'tasksSolved'
  | 'runs'
  | 'failedRuns'
  | 'checkinsShown'
  | 'checkinsAnswered'
  | 'triggers'
  | 'hintsDelivered'
  | 'hintsShown'
  | 'hintsHelpful'
  | 'hintsNotHelpful'
  | 'chatMessages'
  | 'promptsShown'
>;

const SUMMARY_TYPES: EventType[] = [
  'code.run',
  'test.result',
  'checkin.shown',
  'checkin.response',
  'support.trigger',
  'hint.shown',
  'hint.rated',
  'chat.message',
  'script.shown',
];

/** Counts of one session's events, added in clientMono order. */
class SessionTally {
  private readonly runs = new Map<string, 'ok' | 'error' | 'timeout'>();
  private readonly results = new Map<string, { passed: number; total: number }>();
  private readonly solved = new Set<string>();
  private readonly ratings = new Map<string, 'helpful' | 'not_helpful'>();
  private checkinsShown = 0;
  private checkinsAnswered = 0;
  private triggers = 0;
  private hintsDelivered = 0;
  private hintsShown = 0;
  private chatMessages = 0;
  private promptsShown = 0;

  add(event: StoredEvent): void {
    switch (event.type) {
      case 'code.run':
        this.runs.set(event.payload.runId, event.payload.status);
        break;
      case 'test.result':
        this.results.set(event.payload.runId, event.payload);
        if (event.payload.total > 0 && event.payload.passed === event.payload.total) {
          this.solved.add(event.payload.taskId);
        }
        break;
      case 'checkin.shown':
        this.checkinsShown += 1;
        break;
      case 'checkin.response':
        if (event.payload.outcome === 'answered') this.checkinsAnswered += 1;
        break;
      case 'support.trigger':
        this.triggers += 1;
        if (event.payload.outcome === 'delivered') this.hintsDelivered += 1;
        break;
      case 'hint.shown':
        this.hintsShown += 1;
        break;
      case 'hint.rated':
        // A later rating of the same hint replaces the earlier one.
        this.ratings.set(event.payload.hintId, event.payload.rating);
        break;
      case 'chat.message':
        this.chatMessages += 1;
        break;
      case 'script.shown':
        this.promptsShown += 1;
        break;
      default:
        break;
    }
  }

  counts(): Counts {
    // As the support rules judge a run: failed unless it ran and passed every test.
    let failedRuns = 0;
    for (const [runId, status] of this.runs) {
      const result = this.results.get(runId);
      if (status !== 'ok' || !result || result.total === 0 || result.passed < result.total) {
        failedRuns += 1;
      }
    }
    const ratings = [...this.ratings.values()];
    return {
      tasksSolved: this.solved.size,
      runs: this.runs.size,
      failedRuns,
      checkinsShown: this.checkinsShown,
      checkinsAnswered: this.checkinsAnswered,
      triggers: this.triggers,
      hintsDelivered: this.hintsDelivered,
      hintsShown: this.hintsShown,
      hintsHelpful: ratings.filter((r) => r === 'helpful').length,
      hintsNotHelpful: ratings.filter((r) => r === 'not_helpful').length,
      chatMessages: this.chatMessages,
      promptsShown: this.promptsShown,
    };
  }
}

const NO_EVENTS: Counts = new SessionTally().counts();

/**
 * One row per session. Events are read with a cursor in session order, so only one session's
 * counts are held at a time.
 */
export async function sessionSummaryRows(
  ctx: AppContext,
  scope: ExportScope,
  sessions: readonly SessionDoc[],
  participants: readonly ParticipantDoc[],
  conditions: readonly ConditionDoc[],
  groups: readonly GroupDoc[],
): Promise<SessionSummaryRow[]> {
  const counts = new Map<string, Counts>();
  let sessionId = '';
  let tally = new SessionTally();
  const cursor = ctx.c.events
    .find({ ...scope, type: { $in: SUMMARY_TYPES } })
    .sort({ sessionId: 1, clientMono: 1 });
  for await (const doc of cursor) {
    if (doc.sessionId !== sessionId) {
      if (sessionId !== '') counts.set(sessionId, tally.counts());
      sessionId = doc.sessionId;
      tally = new SessionTally();
    }
    tally.add(toEvent(doc));
  }
  if (sessionId !== '') counts.set(sessionId, tally.counts());

  const participantById = new Map(participants.map((p) => [p._id, p]));
  const conditionName = new Map(conditions.map((c) => [c._id, c.name]));
  const groupById = new Map(groups.map((g) => [g._id, g]));
  return sessions.map((s) => {
    const participant = participantById.get(s.participantId);
    const group = s.groupId ? groupById.get(s.groupId) : undefined;
    const tally = counts.get(s._id) ?? NO_EVENTS;
    return {
      sessionId: s._id,
      participantId: s.participantId,
      participantCode: participant?.code ?? '',
      isTest: participant?.isTest ?? false,
      conditionId: s.conditionId,
      condition: conditionName.get(s.conditionId) ?? '',
      groupId: s.groupId,
      groupCode: group?.code ?? null,
      startedAlone: s.groupState === 'alone',
      session: s.index,
      attempt: s.attempt,
      status: s.status,
      endReason: s.endReason,
      startedAt: s.startedAt.toISOString(),
      endedAt: s.endedAt?.toISOString() ?? null,
      durationMs: s.endedAt ? s.endedAt.getTime() - s.startedAt.getTime() : null,
      tasks: s.tasks.length,
      ...tally,
      // A group member's own events hold only the runs they started.
      tasksSolved: group ? group.solved.length : tally.tasksSolved,
    };
  });
}

/** One row per group of the study. */
export function groupRows(
  groups: readonly GroupDoc[],
  conditions: readonly ConditionDoc[],
): GroupRow[] {
  const conditionName = new Map(conditions.map((c) => [c._id, c.name]));
  return groups.map((g) => ({
    groupId: g._id,
    groupCode: g.code,
    conditionId: g.conditionId,
    condition: conditionName.get(g.conditionId) ?? '',
    session: g.sessionIndex,
    formation: g.formation,
    team: g.team,
    size: g.members.length,
    formedAt: g.formedAt.toISOString(),
    endedAt: g.endedAt?.toISOString() ?? null,
    durationMs: g.endedAt ? g.endedAt.getTime() - g.formedAt.getTime() : null,
    tasksSolved: g.solved.length,
    synthetic: g.synthetic,
  }));
}

/** The events the member summary reads. */
const STAT_TYPES: EventType[] = [
  'code.edit',
  'code.run',
  'test.result',
  'chat.message',
  'script.shown',
  'script.trigger',
];

/**
 * One row per member of each group, leaving out members who withdrew; the shares count only the
 * others. One group's events are read at a time.
 */
export async function groupMemberRows(
  ctx: AppContext,
  scope: ExportScope,
  groups: readonly GroupDoc[],
  participants: readonly ParticipantDoc[],
  now: Date,
): Promise<GroupMemberRow[]> {
  const withdrawn = new Set(scope.participantId.$nin);
  const codeOf = new Map(participants.map((p) => [p._id, p.code]));
  const rows: GroupMemberRow[] = [];
  for (const group of groups) {
    const members = group.members.filter((m) => !withdrawn.has(m.participantId));
    if (members.length === 0) continue;
    const events = await ctx.c.events
      .find<StatEvent>(
        {
          ...scope,
          sessionId: { $in: members.map((m) => m.sessionId) },
          type: { $in: STAT_TYPES },
        },
        { projection: { _id: 0, participantId: 1, type: 1, clientTs: 1, payload: 1 } },
      )
      .toArray();
    const summary = groupSummary(
      members.map((m) => m.participantId),
      events,
      group.endedAt ?? now,
    );
    for (const [i, s] of summary.entries()) {
      const member = members[i];
      if (!member) continue;
      rows.push({
        groupId: group._id,
        groupCode: group.code,
        participantId: s.participantId,
        participantCode: codeOf.get(s.participantId) ?? '',
        sessionId: member.sessionId,
        label: member.label,
        joinedAt: member.joinedAt.toISOString(),
        charsTyped: s.charsTyped,
        charsDeleted: s.charsDeleted,
        runs: s.runs,
        failedRuns: s.failedRuns,
        chatMessages: s.chatMessages,
        driverMinutes: s.driverMinutes,
        promptsShown: s.promptsShown,
        shareTyped: s.shares.typed,
        shareDeleted: s.shares.deleted,
        shareRuns: s.shares.runs,
        shareFailedRuns: s.shares.failedRuns,
        shareChatMessages: s.shares.chatMessages,
        shareDriver: s.shares.driver,
      });
    }
  }
  return rows;
}

/** One row per task of each scheduled session; one row without a task before the study opens. */
export function scheduleRows(study: StudyDoc): ScheduleRow[] {
  return study.schedule.flatMap((scheduled, i): ScheduleRow[] => {
    const base = {
      session: i + 1,
      title: scheduled.title,
      taskSetId: scheduled.taskSetId,
      opensAt: scheduled.opensAt?.toISOString() ?? null,
      minGapHours: scheduled.minGapHours,
    };
    if (scheduled.tasks.length === 0) {
      return [{ ...base, position: null, taskId: null, taskVersion: null }];
    }
    return scheduled.tasks.map((task, j) => ({
      ...base,
      position: j + 1,
      taskId: task.id,
      taskVersion: task.version,
    }));
  });
}

/** The codebook: one row per item of every version of every questionnaire. */
export function questionnaireItemRows(
  questionnaires: readonly QuestionnaireDoc[],
): QuestionnaireItemRow[] {
  return questionnaires.flatMap((q) =>
    q.versions.flatMap((v) =>
      v.items.map((item, i) => ({
        questionnaireId: q._id,
        title: q.title,
        when: q.when,
        sessions: q.sessions,
        version: v.version,
        publishedAt: v.publishedAt.toISOString(),
        position: i + 1,
        itemId: item.id,
        type: item.type,
        text: item.text,
        required: item.required,
        min: item.type === 'likert' ? item.min : null,
        max: item.type === 'likert' ? item.max : null,
        step: item.type === 'likert' ? item.step : null,
        minLabel: item.type === 'likert' ? item.minLabel : null,
        maxLabel: item.type === 'likert' ? item.maxLabel : null,
        subscale: item.type === 'likert' ? item.subscale : null,
        reverse: item.type === 'likert' ? item.reverse : null,
        multiple: item.type === 'choice' ? item.multiple : null,
        options: item.type === 'choice' ? item.options : null,
        maxLength: item.type === 'text' ? item.maxLength : null,
      })),
    ),
  );
}

/** Every questionnaire answer, long format, and the subscale scores of each response. */
export async function questionnaireResponseRows(
  ctx: AppContext,
  scope: ExportScope,
  sessions: readonly SessionDoc[],
  questionnaires: readonly QuestionnaireDoc[],
): Promise<{ answers: QuestionnaireAnswerRow[]; scores: QuestionnaireScoreRow[] }> {
  const sessionIndex = new Map(sessions.map((s) => [s._id, s.index]));
  const itemsOf = new Map<string, QuestionnaireItem[]>(
    questionnaires.flatMap((q) =>
      q.versions.map((v) => [`${q._id}@${String(v.version)}`, v.items]),
    ),
  );
  const answers: QuestionnaireAnswerRow[] = [];
  const scores: QuestionnaireScoreRow[] = [];
  const cursor = ctx.c.events
    .find({ ...scope, type: 'questionnaire.response' })
    .sort({ sessionId: 1, clientMono: 1 });
  for await (const doc of cursor) {
    const event = toEvent(doc);
    const session = sessionIndex.get(event.sessionId);
    if (event.type !== 'questionnaire.response' || session === undefined) continue;
    const { questionnaireId, version, when } = event.payload;
    const response = {
      responseId: event.eventId,
      questionnaireId,
      version,
      when,
      participantId: event.participantId,
      sessionId: event.sessionId,
      session,
      answeredAt: event.serverTs,
    };
    for (const answer of event.payload.answers) {
      answers.push({
        ...response,
        itemId: answer.itemId,
        value: answer.value ?? null,
        text: answer.text ?? null,
        choices: answer.choices ?? null,
      });
    }
    const items = itemsOf.get(`${questionnaireId}@${String(version)}`) ?? [];
    for (const score of scoreResponse(items, event.payload.answers)) {
      scores.push({ ...response, ...score });
    }
  }
  return { answers, scores };
}

const HINT_TYPES: EventType[] = [
  'support.trigger',
  'hint.shown',
  'hint.rated',
  'hint.closed',
  'llm.call',
];

/** Rows of one session's hints, built as its events are read. */
class SessionHints {
  private readonly rows = new Map<string, HintRow>();
  private readonly calls = new Map<string, PayloadOf<'llm.call'>[]>();

  constructor(private readonly base: Pick<HintRow, SessionColumns>) {}

  add(event: StoredEvent): void {
    switch (event.type) {
      case 'support.trigger': {
        const { hintId, triggerId, rule, reason, taskId, outcome } = event.payload;
        if (outcome !== 'delivered' || !hintId) break;
        this.rows.set(hintId, {
          ...this.base,
          hintId,
          triggerId,
          rule,
          reason,
          taskId,
          triggeredMs: event.clientMono,
          ...EMPTY_HINT,
        });
        break;
      }
      case 'hint.shown': {
        const row = this.rows.get(event.payload.hintId);
        if (row?.shownMs !== null) break;
        const { kind, hintIndex, text, why, fallback } = event.payload;
        Object.assign(row, {
          shownMs: event.clientMono,
          kind,
          hintIndex,
          text,
          why,
          fallback: fallback ?? null,
        });
        break;
      }
      case 'hint.rated': {
        const row = this.rows.get(event.payload.hintId);
        if (row) row.rating = event.payload.rating;
        break;
      }
      case 'hint.closed': {
        const row = this.rows.get(event.payload.hintId);
        if (row) row.closed ??= event.payload.reason;
        break;
      }
      case 'llm.call': {
        const calls = this.calls.get(event.payload.hintId) ?? [];
        calls.push(event.payload);
        this.calls.set(event.payload.hintId, calls);
        break;
      }
      default:
        break;
    }
  }

  done(): HintRow[] {
    return [...this.rows.values()].map((row) => {
      const calls = (this.calls.get(row.hintId) ?? []).sort((a, b) => a.attempt - b.attempt);
      const last = calls.at(-1);
      if (!last) return row;
      const sum = (key: 'latencyMs' | 'inputTokens' | 'outputTokens'): number | null =>
        calls.some((c) => c[key] !== undefined)
          ? calls.reduce((total, c) => total + (c[key] ?? 0), 0)
          : null;
      return {
        ...row,
        provider: last.provider,
        model: last.model,
        modelVersion: last.modelVersion ?? null,
        promptVersion: last.promptVersion,
        attempts: calls.length,
        prompt: last.prompt,
        reply: last.reply ?? null,
        check: last.check ?? null,
        latencyMs: sum('latencyMs'),
        inputTokens: sum('inputTokens'),
        outputTokens: sum('outputTokens'),
      };
    });
  }
}

type SessionColumns =
  | 'sessionId'
  | 'participantId'
  | 'participantCode'
  | 'conditionId'
  | 'condition'
  | 'groupId'
  | 'groupCode';

const EMPTY_HINT = {
  shownMs: null,
  kind: null,
  hintIndex: null,
  text: null,
  why: null,
  fallback: null,
  provider: null,
  model: null,
  modelVersion: null,
  promptVersion: null,
  attempts: 0,
  prompt: null,
  reply: null,
  check: null,
  latencyMs: null,
  inputTokens: null,
  outputTokens: null,
  rating: null,
  closed: null,
} satisfies Partial<HintRow>;

/**
 * One row per hint given, in session order and then trigger order. Events are read with a cursor
 * in session order, so only one session's hints are held at a time.
 */
export async function hintRows(
  ctx: AppContext,
  scope: ExportScope,
  sessions: readonly SessionDoc[],
  participants: readonly ParticipantDoc[],
  conditions: readonly ConditionDoc[],
  groups: readonly GroupDoc[],
): Promise<HintRow[]> {
  const sessionById = new Map(sessions.map((s) => [s._id, s]));
  const codeOf = new Map(participants.map((p) => [p._id, p.code]));
  const conditionName = new Map(conditions.map((c) => [c._id, c.name]));
  const groupCode = new Map(groups.map((g) => [g._id, g.code]));
  const baseOf = (s: SessionDoc): Pick<HintRow, SessionColumns> => ({
    sessionId: s._id,
    participantId: s.participantId,
    participantCode: codeOf.get(s.participantId) ?? '',
    conditionId: s.conditionId,
    condition: conditionName.get(s.conditionId) ?? '',
    groupId: s.groupId,
    groupCode: s.groupId ? (groupCode.get(s.groupId) ?? null) : null,
  });

  const rows: HintRow[] = [];
  let current: SessionHints | null = null;
  let sessionId = '';
  const cursor = ctx.c.events
    .find({ ...scope, type: { $in: HINT_TYPES } })
    .sort({ sessionId: 1, clientMono: 1 });
  for await (const doc of cursor) {
    if (doc.sessionId !== sessionId) {
      if (current) rows.push(...current.done());
      sessionId = doc.sessionId;
      const session = sessionById.get(sessionId);
      current = session ? new SessionHints(baseOf(session)) : null;
    }
    current?.add(toEvent(doc));
  }
  if (current) rows.push(...current.done());
  return rows;
}
