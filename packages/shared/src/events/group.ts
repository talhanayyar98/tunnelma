import { z } from 'zod';

import { GroupCode, GroupFormation, MemberLabel, ScriptKind } from '../groups';
import { Id } from '../ids';
import { TaskId } from '../tasks';

/** Made by the server in each member's session when the group forms; groupId names the group. */
export const GroupFormedPayload = z.object({
  groupCode: GroupCode,
  formation: GroupFormation,
  members: z
    .array(
      z.object({
        participantId: Id.describe('Member.'),
        label: MemberLabel,
      }),
    )
    .min(1)
    .describe('Members, in joining order.'),
  waitedMs: z
    .number()
    .min(0)
    .meta({ description: 'How long this member waited in the waiting room.', unit: 'ms' }),
});

/** Made by the server when a member's live connection opens or closes. */
export const GroupPresencePayload = z.object({
  state: z
    .enum(['online', 'offline'])
    .describe(
      "online: the member's live connection opened. offline: it closed, or stopped answering for about 30 s.",
    ),
});

export const CHAT_MESSAGE_LIMIT = 500;

/** Sent over the live connection; stored by the server once checked. */
export const ChatMessagePayload = z.object({
  messageId: Id.describe('Id of the message.'),
  taskId: TaskId.describe('Task on screen when it was sent.'),
  text: z
    .string()
    .min(1)
    .max(CHAT_MESSAGE_LIMIT)
    .describe('The message as written. Participants may have typed personal details.'),
});

export const ScriptOutcome = z
  .enum(['delivered', 'logged_only', 'cooldown'])
  .describe(
    'delivered: the group saw the prompt. logged_only: the condition only logs this script. cooldown: too soon after the last prompt of this script.',
  );
export type ScriptOutcome = z.infer<typeof ScriptOutcome>;

/** Made by the server: one per trigger, in each member's session, whether or not a prompt followed. */
export const ScriptTriggerPayload = z.object({
  triggerId: Id.describe('Id of the trigger; the same in every member’s session.'),
  script: ScriptKind,
  reason: z
    .string()
    .max(300)
    .describe('Plain-language reason in the study’s language, as in "Why am I seeing this?".'),
  outcome: ScriptOutcome,
  taskId: TaskId.describe('Task on screen.'),
  driverId: Id.optional().describe('role_swap: the member who is driver from now on.'),
  runId: Id.optional().describe('explain_before_run: the run that was asked for (see code.run).'),
  shares: z
    .array(
      z.object({
        participantId: Id.describe('Member.'),
        share: z.number().min(0).max(1).describe('Share of the characters typed in the window.'),
      }),
    )
    .optional()
    .describe('turn_taking: how the typing was shared.'),
});

export const ScriptShownPayload = z.object({
  triggerId: Id.describe('Trigger (see script.trigger).'),
  script: ScriptKind,
  text: z.string().max(1_000).describe('Prompt text as shown.'),
  why: z.string().max(300).describe('The "Why am I seeing this?" line as shown.'),
});

export const ScriptClosedPayload = z.object({
  triggerId: Id.describe('Trigger (see script.trigger).'),
  reason: z
    .enum(['acknowledged', 'dismissed', 'replaced', 'task_changed', 'session_end'])
    .describe(
      'acknowledged: the member pressed OK, or "Run now". dismissed: they closed it. replaced: a newer prompt of the same script took its place. task_changed: the group moved to another task. session_end: the session ended.',
    ),
  waitedMs: z.number().min(0).optional().meta({
    description: 'explain_before_run, for the member who ran: from the prompt to "Run now".',
    unit: 'ms',
  }),
});
