/**
 * Training data from a study export: one row per answered check-in, with the course features of
 * the moment the check-in appeared (only events before it) and the answer as the label. Dismissed
 * and expired check-ins are left out. Withdrawn participants are not in exports, so they never end
 * up in training data.
 *
 * For a lab model (`lab`), each row also has the signal features of the minute before the
 * check-in appeared (lab-features.ts); check-ins without webcam and mouse windows in that minute
 * are left out. A course table never reads signal events.
 */
import type { PayloadOf } from '@tunnelma/shared';
import { COURSE_FEATURES, ClientEvent, LAB_FEATURES, STRUGGLING_ANSWERS } from '@tunnelma/shared';

import { csvLine } from '../../export/csv';
import type { FeatureEvent, MemberEvents } from './features';
import { FEATURE_EVENT_TYPES, courseFeatures, withGroupWork } from './features';
import type { SignalEvent } from './lab-features';
import { SIGNAL_EVENT_TYPES, labSignalFeatures } from './lab-features';

/** The columns of sessions.csv the dataset uses. */
export interface DatasetSession {
  id: string;
  participantId: string;
  conditionId: string;
  groupId: string | null;
  /** Server time the session started, ms since the epoch. */
  startedAt: number;
}

export type Label = 'struggling' | 'not_struggling';

export interface DatasetRow {
  participantId: string;
  sessionId: string;
  conditionId: string;
  groupId: string | null;
  checkinId: string;
  taskId: string;
  /** Session time the check-in appeared. */
  atMs: number;
  answer: string;
  label: Label;
  /** The course features, and for a lab table the signal features. */
  features: Record<string, number>;
}

/** Columns before the features; training treats every other column as a feature. */
export const DATASET_META_COLUMNS = [
  'participantId',
  'sessionId',
  'conditionId',
  'groupId',
  'checkinId',
  'taskId',
  'atMs',
  'answer',
  'label',
] as const;

interface Shown {
  type: 'checkin.shown';
  clientMono: number;
  payload: PayloadOf<'checkin.shown'>;
}
type DatasetEvent = FeatureEvent | Shown | SignalEvent;

/** The table's kind: course features only, or with the signal features for a lab model. */
export interface DatasetOptions {
  lab?: boolean;
}

/**
 * Reads events.jsonl: the events the dataset uses, checked against the event schema, by session.
 * Other event types, and signal events unless for a lab table, are skipped unread.
 */
export function readEvents(
  jsonl: string,
  options: DatasetOptions = {},
): Map<string, DatasetEvent[]> {
  const read: readonly string[] = [
    ...FEATURE_EVENT_TYPES,
    'checkin.shown',
    ...(options.lab ? SIGNAL_EVENT_TYPES : []),
  ];
  const bySession = new Map<string, DatasetEvent[]>();
  for (const [index, line] of jsonl.split('\n').entries()) {
    if (!line.trim()) continue;
    const raw: unknown = JSON.parse(line);
    const type = typeof raw === 'object' && raw !== null && 'type' in raw ? raw.type : undefined;
    if (typeof type !== 'string' || !read.includes(type)) continue;
    const parsed = ClientEvent.safeParse(raw);
    if (!parsed.success)
      throw new Error(`events.jsonl line ${String(index + 1)} is not a valid event.`);
    const event = parsed.data as DatasetEvent & { sessionId: string };
    const list = bySession.get(event.sessionId) ?? [];
    list.push(event);
    bySession.set(event.sessionId, list);
  }
  return bySession;
}

export function datasetRows(
  sessions: readonly DatasetSession[],
  events: ReadonlyMap<string, readonly DatasetEvent[]>,
  options: DatasetOptions = {},
): DatasetRow[] {
  const rows: DatasetRow[] = [];
  for (const session of sessions) {
    const own = events.get(session.id) ?? [];
    const others: MemberEvents<DatasetEvent>[] = session.groupId
      ? sessions
          .filter((s) => s.groupId === session.groupId && s.id !== session.id)
          .map((s) => ({
            events: events.get(s.id) ?? [],
            startedLaterMs: s.startedAt - session.startedAt,
          }))
      : [];
    const view = withGroupWork(own, others);
    const shownAt = new Map(
      own.flatMap((e) => (e.type === 'checkin.shown' ? [[e.payload.checkinId, e.clientMono]] : [])),
    );
    for (const e of own) {
      if (e.type !== 'checkin.response' || e.payload.outcome !== 'answered') continue;
      const { checkinId, itemId } = e.payload;
      const at = shownAt.get(checkinId);
      if (at === undefined || itemId === undefined) continue;
      const result = courseFeatures(view, at);
      if (!result) continue;
      // The signals are the member's own, like their check-ins.
      const signals = options.lab ? labSignalFeatures(own, at) : null;
      if (options.lab && !signals) continue;
      rows.push({
        participantId: session.participantId,
        sessionId: session.id,
        conditionId: session.conditionId,
        groupId: session.groupId,
        checkinId,
        taskId: result.taskId,
        atMs: at,
        answer: itemId,
        label: STRUGGLING_ANSWERS.includes(itemId) ? 'struggling' : 'not_struggling',
        features: { ...result.features, ...signals },
      });
    }
  }
  return rows;
}

/** The rows as CSV, features in the order of COURSE_FEATURES (LAB_FEATURES for a lab table). */
export function datasetCsv(rows: readonly DatasetRow[], options: DatasetOptions = {}): string {
  const names: readonly string[] = options.lab ? LAB_FEATURES : COURSE_FEATURES;
  const lines = [csvLine([...DATASET_META_COLUMNS, ...names])];
  for (const row of rows) {
    lines.push(
      csvLine([
        row.participantId,
        row.sessionId,
        row.conditionId,
        row.groupId,
        row.checkinId,
        row.taskId,
        row.atMs,
        row.answer,
        row.label,
        ...names.map((name) => row.features[name] ?? null),
      ]),
    );
  }
  return lines.join('');
}
