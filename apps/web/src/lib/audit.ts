/** The activity log in words. */
import type { AuditAction, AuditEntry } from '@tunnelma/shared';

export const ACTION_LABEL: Record<AuditAction, string> = {
  'study.create': 'Created the study',
  'study.update': 'Changed the study',
  'study.open': 'Opened the study',
  'study.close': 'Closed the study',
  'study.reopen': 'Reopened the study',
  'study.join_code': 'Made a new join code',
  'study.task_versions': 'Moved to newer task versions',
  'study.export': 'Exported the data',
  'study.data_deleted': 'Deleted the participant data',
  'study.llm_try': 'Tried a generated hint',
  'condition.create': 'Added a condition',
  'condition.update': 'Changed a condition',
  'condition.delete': 'Removed a condition',
  'questionnaire.create': 'Added a questionnaire',
  'questionnaire.update': 'Changed a questionnaire',
  'questionnaire.delete': 'Removed a questionnaire',
  'participants.create': 'Made personal codes',
  'participant.withdraw': 'Withdrew a participant',
  'participant.data_deleted': 'Deleted a participant’s data',
  'session.view': 'Viewed a session',
  'group.view': 'Viewed a group',
  'task.create': 'Created a task',
  'task.update': 'Changed a task',
  'task.tested': 'Tested a task',
  'task.archive': 'Archived a task',
  'task.restore': 'Restored a task',
  'task.delete': 'Deleted a task',
  'task.import': 'Imported a task',
  'task_set.create': 'Created a task set',
  'task_set.update': 'Changed a task set',
  'task_set.archive': 'Archived a task set',
  'task_set.restore': 'Restored a task set',
  'task_set.import': 'Imported a task set',
  'researcher.create': 'Created an account',
  'researcher.role': 'Changed a role',
  'researcher.password_reset': 'Reset a password',
  'researcher.disable': 'Deactivated an account',
  'researcher.enable': 'Reactivated an account',
  'researcher.password_change': 'Changed their password',
};

/** Who acted: a researcher, the participant themselves, or the system. */
export function actorName(entry: Pick<AuditEntry, 'actor' | 'action' | 'details'>): string {
  if (entry.actor) return entry.actor.name;
  if (entry.action === 'participant.withdraw') return 'The participant';
  return 'System';
}
