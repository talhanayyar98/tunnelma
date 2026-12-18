import type { z } from 'zod';

import type { Cell, Column } from './dictionary/columns';
import { columnsOf, rowOf } from './dictionary/columns';
import { ConsentRecord, Condition, Participant, Session } from './entities';
import type { EventType, StoredEvent } from './events';
import { EVENT_SCHEMAS, StoredEnvelope } from './events';
import {
  GroupMemberRow,
  GroupRow,
  HintRow,
  QuestionnaireAnswerRow,
  QuestionnaireItemRow,
  QuestionnaireScoreRow,
  ScheduleRow,
  SessionSummaryRow,
} from './export-rows';
import { TaskVersionRow } from './tasks';

/** The tables in every study export, besides the event files. */
export const EXPORT_TABLES: { file: string; description: string; schema: z.ZodType }[] = [
  { file: 'participants.csv', description: 'One row per participant.', schema: Participant },
  { file: 'sessions.csv', description: 'One row per session.', schema: Session },
  {
    file: 'session_summary.csv',
    description:
      'One row per session with counts from its events: the table for comparing conditions.',
    schema: SessionSummaryRow,
  },
  { file: 'conditions.csv', description: 'One row per condition of the study.', schema: Condition },
  {
    file: 'groups.csv',
    description: 'One row per group: members of a group condition who worked together.',
    schema: GroupRow,
  },
  {
    file: 'group_members.csv',
    description:
      'One row per group member, with what they did and their share of the group’s total. Members who withdrew have no row, and the shares count only the others.',
    schema: GroupMemberRow,
  },
  {
    file: 'hints.csv',
    description:
      'One row per hint given, with what the participant saw and, for generated hints, the last request to the model and its reply.',
    schema: HintRow,
  },
  {
    file: 'consents.csv',
    description: 'One row per consent given, with the exact text version.',
    schema: ConsentRecord,
  },
  {
    file: 'task_versions.csv',
    description:
      'One row per task version the study used: those its sessions got and those its schedule fixed.',
    schema: TaskVersionRow,
  },
  {
    file: 'schedule.csv',
    description: 'One row per task of each scheduled session, with the task version it uses.',
    schema: ScheduleRow,
  },
  {
    file: 'questionnaire_items.csv',
    description: 'The questionnaire codebook: one row per item of every version.',
    schema: QuestionnaireItemRow,
  },
  {
    file: 'questionnaire_answers.csv',
    description: 'One row per answer (long format); skipped items have no row.',
    schema: QuestionnaireAnswerRow,
  },
  {
    file: 'questionnaire_scores.csv',
    description: 'One row per questionnaire response and subscale: the subscale mean.',
    schema: QuestionnaireScoreRow,
  },
];

/** CSV file name of an event type, such as `events_code_run.csv`. */
export function eventFileName(type: EventType): string {
  return `events_${type.replaceAll('.', '_')}.csv`;
}

let envelopeCache: Column[] | undefined;
const payloadCache = new Map<EventType, Column[]>();

/** Columns every event file starts with (the event type is in the file name). */
export function envelopeColumns(): Column[] {
  envelopeCache ??= columnsOf(StoredEnvelope);
  return envelopeCache;
}

/** Payload columns of one event type, after the envelope columns. */
export function payloadColumns(type: EventType): Column[] {
  let columns = payloadCache.get(type);
  if (!columns) {
    const schema = EVENT_SCHEMAS.find((s) => s.shape.type.value === type);
    if (!schema) throw new Error(`Unknown event type: ${type}`);
    columns = columnsOf(schema.shape.payload);
    payloadCache.set(type, columns);
  }
  return columns;
}

/** All columns of an event file, in order. */
export function eventColumns(type: EventType): Column[] {
  return [...envelopeColumns(), ...payloadColumns(type)];
}

/** One CSV row of a stored event, matching `eventColumns(event.type)`. */
export function eventRow(event: StoredEvent): Cell[] {
  return [...rowOf(event, envelopeColumns()), ...rowOf(event.payload, payloadColumns(event.type))];
}
