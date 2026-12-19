/**
 * Group work: how groups form, what a group condition offers (chat and collaboration scripts),
 * and the group itself. Members of a group each keep their own session; the sessions share the
 * group's id.
 */
import { z } from 'zod';

import { Id, IsoDateTime } from './ids';
import { listOf } from './language';
import type { StudyLanguage } from './language';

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

/** The colour names as members see them, in each language. Data keeps the English ones. */
export const MEMBER_LABEL_NAMES: Record<StudyLanguage, Record<MemberLabel, string>> = {
  en: { Violet: 'Violet', Amber: 'Amber', Teal: 'Teal', Rose: 'Rose' },
  fi: { Violet: 'Violetti', Amber: 'Meripihka', Teal: 'Turkoosi', Rose: 'Ruusu' },
};

/**
 * Why a collaboration prompt appeared, in plain language and in the study's language: logged and
 * shown as "Why am I seeing this?". For explain_before_run, `by` words it for one member: "You
 * pressed Run" or "Amber pressed Run".
 */
export function scriptReason(
  script: ScriptKind,
  config: CollaborationConfig,
  detail: {
    share?: number;
    first?: boolean;
    driverFinished?: boolean;
    by?: 'you' | MemberLabel;
  } = {},
  language: StudyLanguage = 'en',
): string {
  const fi = language === 'fi';
  switch (script) {
    case 'role_swap': {
      const minutes = String(config.roleSwap.everyMin);
      if (detail.first) {
        return fi
          ? `Roolit jaetaan, kun ryhmä muodostuu, ja ne vaihtuvat ${minutes} minuutin välein`
          : `Roles are given when the group forms and swap every ${minutes} min`;
      }
      if (detail.driverFinished) {
        return fi ? 'Kuljettaja lopetti istuntonsa' : 'The driver finished their session';
      }
      return fi ? `Roolit vaihtuvat ${minutes} minuutin välein` : `Roles swap every ${minutes} min`;
    }
    case 'explain_before_run':
      if (detail.by === 'you') return fi ? 'Painoit Suorita' : 'You pressed Run';
      if (detail.by) {
        const name = MEMBER_LABEL_NAMES[language][detail.by];
        return fi ? `${name} painoi Suorita` : `${name} pressed Run`;
      }
      return fi ? 'Ryhmän jäsen painoi Suorita' : 'A member pressed Run';
    case 'turn_taking': {
      const percent = String(Math.round((detail.share ?? config.turnTaking.share) * 100));
      const minutes = String(Math.round(config.turnTaking.windowSec / 60));
      return fi
        ? `Yksi jäsen kirjoitti ${percent} % koodista viimeisten ${minutes} minuutin aikana`
        : `One member typed ${percent}% of the code in the last ${minutes} min`;
    }
  }
}

/** How one member sees the group when a prompt appears. */
export interface PromptView {
  /** The member who sees it. */
  you: string;
  /** The members still working, in joining order. */
  members: readonly { participantId: string; label: MemberLabel }[];
  driverId: string | null;
  /** role_swap: the roles are given for the first time. */
  first?: boolean;
}

/** The text of a collaboration prompt as one member sees it, in the study's language. */
export function scriptPromptText(
  script: ScriptKind,
  view: PromptView,
  language: StudyLanguage = 'en',
): string {
  const fi = language === 'fi';
  switch (script) {
    case 'role_swap':
      return fi ? finnishRoles(view) : englishRoles(view);
    case 'explain_before_run':
      return fi
        ? 'Ennen kuin suoritatte koodin, kertokaa toisillenne, mitä odotatte tapahtuvan.'
        : 'Before you run it, tell each other what you expect to happen.';
    case 'turn_taking':
      return fi
        ? 'Yksi teistä on kirjoittanut jo jonkin aikaa suurimman osan koodista. Mitä jos vaihtaisitte kirjoittajaa?'
        : 'One of you has done most of the typing for a while. How about switching who types?';
  }
}

/** The driver and the navigators, "you" first among them. */
function roles(view: PromptView): {
  driver: 'you' | MemberLabel | null;
  navigators: ('you' | MemberLabel)[];
} {
  const nameOf = (id: string): 'you' | MemberLabel | null =>
    id === view.you ? 'you' : (view.members.find((m) => m.participantId === id)?.label ?? null);
  const driver = view.driverId === null ? null : nameOf(view.driverId);
  const navigators = view.members
    .filter((m) => m.participantId !== view.driverId)
    .map((m) => nameOf(m.participantId))
    .filter((n) => n !== null)
    // "you" first: "you and Teal guide".
    .sort((a, b) => Number(b === 'you') - Number(a === 'you'));
  return { driver, navigators };
}

/** "Swap roles: Amber types (driver), you and Teal guide (navigators)." */
function englishRoles(view: PromptView): string {
  const { driver, navigators } = roles(view);
  const start = view.first ? 'Roles' : 'Swap roles';
  const types = driver === 'you' ? 'You type' : `${driver ?? ''} types`;
  if (navigators.length === 0) return `${start}: ${types} (driver).`;
  const guide = navigators.length === 1 && navigators[0] !== 'you' ? 'guides' : 'guide';
  const role = navigators.length === 1 ? 'navigator' : 'navigators';
  return `${start}: ${types} (driver), ${listOf(navigators)} ${guide} (${role}).`;
}

/** "Vaihtakaa rooleja: Meripihka kirjoittaa (kuljettaja), sinä ja Turkoosi opastatte (navigaattorit)." */
function finnishRoles(view: PromptView): string {
  const { driver, navigators } = roles(view);
  const name = (n: 'you' | MemberLabel): string =>
    n === 'you' ? 'sinä' : MEMBER_LABEL_NAMES.fi[n];
  const start = view.first ? 'Roolit' : 'Vaihtakaa rooleja';
  const types = driver === 'you' ? 'Sinä kirjoitat' : `${driver ? name(driver) : ''} kirjoittaa`;
  if (navigators.length === 0) return `${start}: ${types} (kuljettaja).`;
  // The verb agrees with its subject: "sinä opastat", "Turkoosi opastaa", "sinä ja Turkoosi
  // opastatte", "Turkoosi ja Ruusu opastavat".
  const guide =
    navigators.length === 1
      ? navigators[0] === 'you'
        ? 'opastat'
        : 'opastaa'
      : navigators.includes('you')
        ? 'opastatte'
        : 'opastavat';
  const role = navigators.length === 1 ? 'navigaattori' : 'navigaattorit';
  return `${start}: ${types} (kuljettaja), ${listOf(navigators.map(name), 'fi')} ${guide} (${role}).`;
}
