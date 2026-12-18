/** Rows of the export tables that are not stored documents: summaries, the schedule and questionnaires. */
import { z } from 'zod';

import { ParticipantCode, SessionEndReason, SessionStatus } from './entities';
import { HintClosedPayload, HintRatedPayload, HintShownPayload } from './events/support';
import { GroupCode, GroupFormation, MemberLabel } from './groups';
import { Id, IsoDateTime, Slug } from './ids';
import { HintCheck, HintFallback, LlmProviderId, PromptVersion } from './llm';
import { QuestionnaireWhen } from './questionnaires/items';
import { SupportRuleKind } from './support';
import { TaskId, TaskVersion } from './tasks';

const count = (description: string) => z.number().int().min(0).describe(description);

/** One row per session: the table for comparing conditions. */
export const SessionSummaryRow = z.object({
  sessionId: Id.describe('Session (see sessions.csv).'),
  participantId: Id.describe('Participant (see participants.csv).'),
  participantCode: ParticipantCode,
  isTest: z.boolean().describe('True for test participants, who are left out of analyses.'),
  conditionId: Id.describe('Condition (see conditions.csv).'),
  condition: z.string().describe('Name of the condition.'),
  groupId: Id.nullable().describe(
    'Group the session was worked in (see groups.csv); empty if none.',
  ),
  groupCode: GroupCode.nullable(),
  startedAlone: z
    .boolean()
    .describe('True if a group condition’s participant worked alone after the wait limit.'),
  session: z.number().int().min(1).describe('Scheduled session number.'),
  attempt: z.number().int().min(1).describe('Attempt at that scheduled session.'),
  status: SessionStatus.describe('active or ended.'),
  endReason: SessionEndReason.nullable(),
  startedAt: IsoDateTime.describe('When the session started (server time).'),
  endedAt: IsoDateTime.nullable().describe('When it ended (server time); empty if not ended.'),
  durationMs: z
    .number()
    .min(0)
    .nullable()
    .meta({ description: 'From start to end, server time; empty if not ended.', unit: 'ms' }),
  tasks: count('Tasks in the session.'),
  tasksSolved: count(
    'Tasks whose tests all passed at least once; in a group, by a run of any member.',
  ),
  runs: count('Code runs; in a group, those this participant started.'),
  failedRuns: count(
    'Runs that ended in an error or a time limit, or whose tests did not all pass (as the support rules count them).',
  ),
  checkinsShown: count('Check-ins shown.'),
  checkinsAnswered: count('Check-ins answered.'),
  triggers: count('Support triggers, in every condition (see events_support_trigger.csv).'),
  hintsDelivered: count('Triggers that gave a hint.'),
  hintsShown: count('Hints the participant saw.'),
  hintsHelpful: count('Hints rated helpful.'),
  hintsNotHelpful: count('Hints rated not helpful.'),
  chatMessages: count('Chat messages the participant sent (group work).'),
  promptsShown: count('Collaboration prompts the participant saw (group work).'),
});
export type SessionSummaryRow = z.infer<typeof SessionSummaryRow>;

/** One row per group. */
export const GroupRow = z.object({
  groupId: Id.describe('Group id, as in the groupId of events and sessions.'),
  groupCode: GroupCode,
  conditionId: Id.describe('Condition of every member (see conditions.csv).'),
  condition: z.string().describe('Name of the condition.'),
  session: z.number().int().min(1).describe('Scheduled session the group worked on.'),
  formation: GroupFormation,
  team: z
    .number()
    .int()
    .min(1)
    .nullable()
    .describe('Team the members came from (manual formation); empty for random formation.'),
  size: z
    .number()
    .int()
    .min(1)
    .describe('Members, including any who withdrew (they have no row in group_members.csv).'),
  formedAt: IsoDateTime.describe('When the group formed (server time).'),
  endedAt: IsoDateTime.nullable().describe(
    'When the last member’s session ended; empty while any is active.',
  ),
  durationMs: z.number().min(0).nullable().meta({
    description: 'From forming to ending, server time; empty while active.',
    unit: 'ms',
  }),
  tasksSolved: count('Tasks a run of the group solved.'),
  synthetic: z.boolean().describe('True for demo data made by the seed script.'),
});
export type GroupRow = z.infer<typeof GroupRow>;

const share = (what: string) =>
  z
    .number()
    .min(0)
    .max(1)
    .nullable()
    .describe(`The member’s share of the group’s ${what}, 0 to 1; empty if the group had none.`);

/** One row per group member, with what they did and their share of the group's total. */
export const GroupMemberRow = z.object({
  groupId: Id.describe('Group (see groups.csv).'),
  groupCode: GroupCode,
  participantId: Id.describe('Member (see participants.csv).'),
  participantCode: ParticipantCode,
  sessionId: Id.describe('The member’s session (see sessions.csv).'),
  label: MemberLabel,
  joinedAt: IsoDateTime.describe('When the member joined the group.'),
  charsTyped: count('Characters the member typed into the shared code (from code.edit).'),
  charsDeleted: count('Characters the member deleted from the shared code.'),
  runs: count('Runs the member started.'),
  failedRuns: count(
    'Of those, runs that ended in an error or a time limit, or whose tests did not all pass.',
  ),
  chatMessages: count('Chat messages the member sent.'),
  driverMinutes: z.number().min(0).meta({
    description: 'Time as driver, from each role swap to the next; 0 without roles.',
    unit: 'min',
  }),
  promptsShown: count('Collaboration prompts the member saw.'),
  shareTyped: share('typed characters'),
  shareDeleted: share('deleted characters'),
  shareRuns: share('runs'),
  shareFailedRuns: share('failed runs'),
  shareChatMessages: share('chat messages'),
  shareDriver: share('time with a driver'),
});
export type GroupMemberRow = z.infer<typeof GroupMemberRow>;

/** One row per task of each scheduled session. */
export const ScheduleRow = z.object({
  session: z.number().int().min(1).describe('Scheduled session number.'),
  title: z.string().describe('Title of the scheduled session.'),
  taskSetId: Id.nullable().describe('Task set the session takes its tasks from.'),
  opensAt: IsoDateTime.nullable().describe('Earliest time it opens; empty if no date is set.'),
  minGapHours: z
    .number()
    .nullable()
    .meta({ description: 'Least time after the previous session; empty if none.', unit: 'h' }),
  position: z
    .number()
    .int()
    .min(1)
    .nullable()
    .describe('Position of the task in the session; empty if the study has not opened yet.'),
  taskId: TaskId.nullable().describe('Task; empty if the study has not opened yet.'),
  taskVersion: TaskVersion.nullable().describe('Exact task version, fixed when the study opened.'),
});
export type ScheduleRow = z.infer<typeof ScheduleRow>;

/** The questionnaire codebook: one row per item of every version. */
export const QuestionnaireItemRow = z.object({
  questionnaireId: Id.describe('Questionnaire.'),
  title: z.string().describe('Title of the questionnaire.'),
  when: QuestionnaireWhen,
  sessions: z
    .array(z.number().int().min(1))
    .nullable()
    .describe('Scheduled sessions it is asked in; empty for every session.'),
  version: z.number().int().min(1).describe('Questionnaire version, counting from 1.'),
  publishedAt: IsoDateTime.describe('When this version was saved.'),
  position: z.number().int().min(1).describe('Position of the item in the questionnaire.'),
  itemId: Slug.describe('Item id, as in questionnaire_answers.csv.'),
  type: z
    .enum(['likert', 'choice', 'text'])
    .describe('likert: a scale. choice: single or multiple choice. text: free text.'),
  text: z.string().describe('Question or statement as shown.'),
  required: z.boolean().describe('Whether an answer was required.'),
  min: z.number().nullable().describe('Scale items: lowest point.'),
  max: z.number().nullable().describe('Scale items: highest point.'),
  step: z.number().nullable().describe('Scale items: step between points.'),
  minLabel: z.string().nullable().describe('Scale items: label at the low end.'),
  maxLabel: z.string().nullable().describe('Scale items: label at the high end.'),
  subscale: Slug.nullable().describe('Scale items: subscale it is scored in.'),
  reverse: z.boolean().nullable().describe('Scale items: reverse-scored as min + max − answer.'),
  multiple: z.boolean().nullable().describe('Choice items: more than one option allowed.'),
  options: z
    .array(
      z.object({
        id: Slug.describe('Option id, as in the choices column of the answers.'),
        label: z.string().describe('Option as shown.'),
      }),
    )
    .nullable()
    .describe('Choice items: the options, as id and label.'),
  maxLength: z.number().int().nullable().describe('Free-text items: longest answer.'),
});
export type QuestionnaireItemRow = z.infer<typeof QuestionnaireItemRow>;

const response = {
  responseId: Id.describe('The questionnaire.response event.'),
  questionnaireId: Id.describe('Questionnaire (see questionnaire_items.csv).'),
  version: z.number().int().min(1).describe('Version answered (see questionnaire_items.csv).'),
  when: QuestionnaireWhen,
  participantId: Id.describe('Participant (see participants.csv).'),
  sessionId: Id.describe('Session it was asked around.'),
  session: z.number().int().min(1).describe('Scheduled session number.'),
  answeredAt: IsoDateTime.describe('When the server stored the answers.'),
};

/** One row per answer, long format. */
export const QuestionnaireAnswerRow = z.object({
  ...response,
  itemId: Slug.describe('Item answered (see questionnaire_items.csv).'),
  value: z.number().nullable().describe('Scale answer, as given (not reverse-scored).'),
  text: z.string().nullable().describe('Free-text answer.'),
  choices: z.array(Slug).nullable().describe('Chosen option ids.'),
});
export type QuestionnaireAnswerRow = z.infer<typeof QuestionnaireAnswerRow>;

/** One row per response and subscale. */
export const QuestionnaireScoreRow = z.object({
  ...response,
  subscale: Slug.describe('Subscale, as set on its items.'),
  mean: z
    .number()
    .nullable()
    .describe(
      'Mean of the answered items, reverse-scored where marked. Raw NASA-TLX is the mean of its six scales. Empty if none was answered.',
    ),
  answered: count('Items of the subscale answered.'),
  items: count('Items in the subscale.'),
});
export type QuestionnaireScoreRow = z.infer<typeof QuestionnaireScoreRow>;

const sessionMs = (description: string) =>
  z.number().min(0).nullable().meta({ description, unit: 'ms' });

/**
 * One row per hint given: the trigger, what the participant saw, and for generated hints the
 * requests to the model. In a group, each member has a row for the same hint.
 */
export const HintRow = z.object({
  hintId: Id.describe('The hint (see events_hint_shown.csv).'),
  triggerId: Id.describe('Trigger that gave it (see events_support_trigger.csv).'),
  sessionId: Id.describe('Session (see sessions.csv).'),
  participantId: Id.describe('Participant (see participants.csv).'),
  participantCode: ParticipantCode,
  conditionId: Id.describe('Condition (see conditions.csv).'),
  condition: z.string().describe('Name of the condition.'),
  groupId: Id.nullable().describe('Group (see groups.csv); empty for solo work.'),
  groupCode: GroupCode.nullable(),
  rule: SupportRuleKind,
  reason: z.string().describe('Why the rule fired, as logged with the trigger.'),
  taskId: TaskId,
  triggeredMs: sessionMs('Session time of the trigger (clientMono).'),
  shownMs: sessionMs('Session time the hint appeared; empty if it never did.'),
  kind: HintShownPayload.shape.kind.nullable(),
  hintIndex: z.number().int().min(1).nullable().describe('As in events_hint_shown.csv.'),
  text: z.string().nullable().describe('Hint text as shown; empty if it never appeared.'),
  why: z.string().nullable().describe('The "Why am I seeing this?" line as shown.'),
  fallback: HintFallback.nullable(),
  provider: LlmProviderId.nullable().describe('Generated hints: the provider asked.'),
  model: z.string().nullable().describe('Generated hints: the model asked.'),
  modelVersion: z
    .string()
    .nullable()
    .describe('Generated hints: the model version the provider reported.'),
  promptVersion: PromptVersion.nullable().describe(
    'Generated hints: the prompt version (see prompts/<version>.md).',
  ),
  attempts: count(
    'Requests made to the model for this hint (see events_llm_call.csv); 0 when none was made.',
  ),
  prompt: z.string().nullable().describe('The last request to the model, exactly as sent.'),
  reply: z.string().nullable().describe('The model’s last reply, before the output check.'),
  check: HintCheck.nullable(),
  latencyMs: z
    .number()
    .min(0)
    .nullable()
    .meta({ description: 'Time the model took, all attempts together.', unit: 'ms' }),
  inputTokens: z.number().int().min(0).nullable().describe('Tokens sent, all attempts together.'),
  outputTokens: z
    .number()
    .int()
    .min(0)
    .nullable()
    .describe('Tokens received, all attempts together.'),
  rating: HintRatedPayload.shape.rating.nullable().describe('The last rating; empty if none.'),
  closed: HintClosedPayload.shape.reason
    .nullable()
    .describe('How the hint was closed; empty if it was still open when the session ended.'),
});
export type HintRow = z.infer<typeof HintRow>;
