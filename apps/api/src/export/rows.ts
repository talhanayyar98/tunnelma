import type {
  EventType,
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
import type { ConditionDoc, ParticipantDoc, QuestionnaireDoc, SessionDoc, StudyDoc } from '../db';
import { toEvent } from '../db/mappers';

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
>;

const SUMMARY_TYPES: EventType[] = [
  'code.run',
  'test.result',
  'checkin.shown',
  'checkin.response',
  'support.trigger',
  'hint.shown',
  'hint.rated',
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
  return sessions.map((s) => {
    const participant = participantById.get(s.participantId);
    return {
      sessionId: s._id,
      participantId: s.participantId,
      participantCode: participant?.code ?? '',
      isTest: participant?.isTest ?? false,
      conditionId: s.conditionId,
      condition: conditionName.get(s.conditionId) ?? '',
      session: s.index,
      attempt: s.attempt,
      status: s.status,
      endReason: s.endReason,
      startedAt: s.startedAt.toISOString(),
      endedAt: s.endedAt?.toISOString() ?? null,
      durationMs: s.endedAt ? s.endedAt.getTime() - s.startedAt.getTime() : null,
      tasks: s.tasks.length,
      ...(counts.get(s._id) ?? NO_EVENTS),
    };
  });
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
