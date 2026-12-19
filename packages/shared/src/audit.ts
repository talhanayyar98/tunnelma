import { z } from 'zod';

import { Id, IsoDateTime } from './ids';

/** What researchers (and the system) did. Viewing and exporting data are recorded too. */
export const AuditAction = z.enum([
  'study.create',
  'study.update',
  'study.open',
  'study.close',
  'study.reopen',
  'study.join_code',
  'study.task_versions',
  'study.export',
  'study.data_deleted',
  'study.llm_try',
  'condition.create',
  'condition.update',
  'condition.delete',
  'questionnaire.create',
  'questionnaire.update',
  'questionnaire.delete',
  'participants.create',
  'participant.withdraw',
  'participant.data_deleted',
  'session.view',
  'group.view',
  'task.create',
  'task.update',
  'task.tested',
  'task.archive',
  'task.restore',
  'task.delete',
  'task.import',
  'task_set.create',
  'task_set.update',
  'task_set.archive',
  'task_set.restore',
  'task_set.import',
  'researcher.create',
  'researcher.role',
  'researcher.password_reset',
  'researcher.disable',
  'researcher.enable',
  'researcher.password_change',
]);
export type AuditAction = z.infer<typeof AuditAction>;

export const AuditTargetKind = z.enum([
  'study',
  'condition',
  'questionnaire',
  'participant',
  'session',
  'group',
  'task',
  'task_set',
  'researcher',
]);
export type AuditTargetKind = z.infer<typeof AuditTargetKind>;

export const AuditEntry = z.object({
  id: Id,
  at: IsoDateTime,
  actor: z
    .object({ id: Id, name: z.string(), email: z.string() })
    .nullable()
    .describe('Researcher who acted; empty when the system did, such as a scheduled deletion.'),
  action: AuditAction,
  studyId: Id.nullable(),
  target: z.object({ kind: AuditTargetKind, id: z.string(), label: z.string() }),
  details: z.string().nullable().describe('Short description, such as the fields changed.'),
});
export type AuditEntry = z.infer<typeof AuditEntry>;

/** Answer of `GET /audit`, newest first. */
export const AuditResponse = z.object({
  entries: z.array(AuditEntry),
  /** Pass as `before` for the next, older page; empty when there is no more. */
  next: Id.nullable(),
});
export type AuditResponse = z.infer<typeof AuditResponse>;
