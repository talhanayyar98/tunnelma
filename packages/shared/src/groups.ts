/**
 * Group work: how groups form, what a group condition offers (chat and collaboration scripts),
 * and the group itself. Members of a group each keep their own session; the sessions share the
 * group's id.
 */
import { z } from 'zod';

import { Id, IsoDateTime } from './ids';

/** Largest group a condition can ask for. */
export const GROUP_SIZE_MAX = 4;

export const GroupFormation = z
  .enum(['random', 'manual'])
  .describe(
    'random: groups form from the waiting room, first come, first served, anew for every session. manual: teams of participant codes made by the researchers, the same in every session.',
  );
export type GroupFormation = z.infer<typeof GroupFormation>;

export const Grouping = z.object({
  method: GroupFormation,
  waitMinutes: z.number().int().min(1).max(120).nullable().meta({
    description:
      'Minutes a participant waits for their group before they may start on their own; empty to wait as long as it takes.',
    unit: 'min',
  }),
});
export type Grouping = z.infer<typeof Grouping>;

export const DEFAULT_GROUPING: Grouping = { method: 'random', waitMinutes: 5 };

export const ScriptKind = z
  .enum(['role_swap', 'explain_before_run', 'turn_taking'])
  .describe(
    'role_swap: driver and navigator roles that rotate. explain_before_run: a prompt to explain the code before a run. turn_taking: a nudge when one member has done most of the typing.',
  );
export type ScriptKind = z.infer<typeof ScriptKind>;

const seconds = (description: string, min: number, max: number) =>
  z.number().int().min(min).max(max).meta({ description, unit: 's' });

const show = z
  .boolean()
  .describe('Whether students see the prompt; if not, its triggers are only logged.');

/** What a group condition offers besides the shared editor. Ignored in solo conditions. */
export const CollaborationConfig = z.object({
  chat: z.boolean().describe('Whether members can chat.'),
  roleSwap: z.object({
    on: z
      .boolean()
      .describe(
        'Whether the group has driver and navigator roles. Without roles nothing is logged.',
      ),
    everyMin: z
      .number()
      .int()
      .min(1)
      .max(60)
      .meta({ description: 'Minutes between role swaps.', unit: 'min' }),
  }),
  explainBeforeRun: z.object({
    show,
    cooldownSec: seconds('Least time between two prompts in a group.', 0, 3_600),
  }),
  turnTaking: z.object({
    show,
    windowSec: seconds('Time looked back over.', 60, 3_600),
    share: z
      .number()
      .min(0.5)
      .max(1)
      .describe('Share of the typed characters above which one member dominates, such as 0.8.'),
    minChars: z
      .number()
      .int()
      .min(10)
      .max(10_000)
      .describe('Least characters the group must have typed in the window.'),
    cooldownSec: seconds('Least time between two nudges in a group.', 0, 3_600),
  }),
});
export type CollaborationConfig = z.infer<typeof CollaborationConfig>;

export const DEFAULT_COLLABORATION: CollaborationConfig = {
  chat: true,
  roleSwap: { on: false, everyMin: 5 },
  explainBeforeRun: { show: false, cooldownSec: 180 },
  turnTaking: { show: false, windowSec: 300, share: 0.8, minChars: 200, cooldownSec: 300 },
};

/** How members see each other: a colour name, never a code or a real name. */
export const MEMBER_LABELS = ['Violet', 'Amber', 'Teal', 'Rose'] as const;
export const MemberLabel = z.enum(MEMBER_LABELS).describe('Colour name the group saw.');
export type MemberLabel = z.infer<typeof MemberLabel>;

export const GroupCode = z
  .string()
  .regex(/^G\d{3,}$/)
  .describe('Short code of the group, numbered per study: G001, G002, …');

export const GroupMember = z.object({
  participantId: Id.describe('Member (see participants.csv).'),
  sessionId: Id.describe('The member’s session (see sessions.csv).'),
  label: MemberLabel,
  joinedAt: IsoDateTime.describe('When the member joined the group.'),
});
export type GroupMember = z.infer<typeof GroupMember>;

export const Group = z.object({
  id: Id.describe('Group id, as in the groupId of events and sessions.'),
  studyId: Id.describe('Study the group belongs to.'),
  conditionId: Id.describe('Condition of every member.'),
  code: GroupCode,
  sessionIndex: z.number().int().min(1).describe('Scheduled session the group worked on.'),
  formation: GroupFormation,
  team: z
    .number()
    .int()
    .min(1)
    .nullable()
    .describe('Team the members came from (manual formation); empty for random formation.'),
  members: z.array(GroupMember).min(1).max(GROUP_SIZE_MAX).describe('Members, in joining order.'),
  formedAt: IsoDateTime.describe('When the group formed (server time).'),
  endedAt: IsoDateTime.nullable().describe(
    'When the last member’s session ended; empty while any is active.',
  ),
  synthetic: z.boolean().describe('True for demo data made by the seed script.'),
});
export type Group = z.infer<typeof Group>;

export const GroupState = z
  .enum(['waiting', 'grouped', 'alone'])
  .describe(
    'Group conditions only. waiting: in the waiting room. grouped: working in a group. alone: started on their own after the wait limit.',
  );
export type GroupState = z.infer<typeof GroupState>;

/** Why a collaboration prompt appeared, in plain language: logged and shown as "Why am I seeing this?". */
export function scriptReason(
  script: ScriptKind,
  config: CollaborationConfig,
  share?: number,
): string {
  switch (script) {
    case 'role_swap':
      return `Roles swap every ${String(config.roleSwap.everyMin)} min`;
    case 'explain_before_run':
      return 'Someone pressed Run';
    case 'turn_taking': {
      const percent = Math.round((share ?? config.turnTaking.share) * 100);
      const minutes = Math.round(config.turnTaking.windowSec / 60);
      return `One member typed ${String(percent)}% of the code in the last ${String(minutes)} min`;
    }
  }
}
