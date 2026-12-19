import { z } from 'zod';

import { CheckinConfig } from './checkins';
import { CollaborationConfig, GROUP_SIZE_MAX, GroupState, Grouping } from './groups';
import { Id, IsoDateTime, Slug } from './ids';
import { StudyLanguage } from './language';
import { LlmSettings } from './llm';
import { EstimationSettings } from './ml';
import { Schedule } from './schedule';
import { SupportConfig } from './support';
import { TaskId, TaskVersion } from './tasks';

export const StudyMode = z
  .enum(['course', 'lab'])
  .describe(
    'course: no biometric signals at all, for real courses. lab: webcam and mouse signals are possible where the study enables them and the participant consents.',
  );
export type StudyMode = z.infer<typeof StudyMode>;

export const StudyStatus = z
  .enum(['draft', 'active', 'closed'])
  .describe('Participants can join only while the study is active.');
export type StudyStatus = z.infer<typeof StudyStatus>;

/** Six characters without look-alikes (no 0/O, 1/I/L), easy to read out in class. */
export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const JoinCode = z
  .string()
  .regex(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/)
  .describe('Code participants type to join the study.');

export const Signals = z.object({
  mouse: z.boolean().describe('Mouse features (lab mode only).'),
  face: z.boolean().describe('Webcam face features (lab mode only).'),
  faceBlendshapes: z
    .boolean()
    .describe(
      'Also facial-expression scores (MediaPipe blendshapes) with the webcam features. Off by default: they are the closest thing to emotion recognition from the face.',
    ),
});
export type Signals = z.infer<typeof Signals>;

export const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const AssignmentMethod = z
  .enum(['random', 'block', 'manual'])
  .describe(
    'random: each participant gets a condition at random. block: permuted blocks, so the conditions stay balanced. manual: researchers choose the condition when they make participant codes.',
  );
export type AssignmentMethod = z.infer<typeof AssignmentMethod>;

export const Assignment = z.object({
  method: AssignmentMethod,
  blockSize: z
    .number()
    .int()
    .min(1)
    .max(200)
    .nullable()
    .describe(
      'Participants per block, a multiple of the number of conditions; empty for twice that number.',
    ),
});
export type Assignment = z.infer<typeof Assignment>;

export const DEFAULT_ASSIGNMENT: Assignment = { method: 'block', blockSize: null };

export const ConsentVersion = z.object({
  version: z.number().int().min(1).describe('Consent text version, counting from 1.'),
  text: z.string().min(1).max(20_000).describe('Consent text in Markdown, exactly as shown.'),
  sha256: Sha256.describe('SHA-256 of the text, proving which exact text was shown.'),
  publishedAt: IsoDateTime.describe('When this version was saved.'),
});
export type ConsentVersion = z.infer<typeof ConsentVersion>;

export const Study = z.object({
  id: Id.describe('Study id.'),
  slug: Slug.describe(
    'Readable name for links, made from the title, such as intro-python-2027. It follows the title while the study is a draft and is fixed once it opens.',
  ),
  title: z.string().min(1).max(200).describe('Study title.'),
  description: z.string().max(5_000).describe('Description for researchers.'),
  mode: StudyMode,
  language: StudyLanguage,
  status: StudyStatus,
  joinCode: JoinCode,
  signals: Signals.describe('Optional signals the study collects (lab mode only).'),
  consentVersions: z
    .array(ConsentVersion)
    .min(1)
    .describe('Every consent text the study has used; the last is current.'),
  checkins: CheckinConfig,
  schedule: Schedule.describe('Sessions of the study, in order; every condition gets the same.'),
  assignment: Assignment.describe('How participants are assigned to conditions.'),
  grouping: Grouping.describe('How groups form, in conditions with groups.'),
  llm: LlmSettings.nullable().describe(
    'Language model for generated hints; empty when no condition gives generated hints.',
  ),
  estimation: EstimationSettings.nullable().describe(
    'Model that estimates participants’ states; empty when estimation is off.',
  ),
  retentionDays: z
    .number()
    .int()
    .min(1)
    .nullable()
    .describe('Days to keep data after the study closes; empty means no limit set.'),
  openedAt: IsoDateTime.nullable().describe(
    'When the study was first opened, which fixed its task versions; empty for a draft.',
  ),
  closedAt: IsoDateTime.nullable().describe('When the study was closed; empty unless closed.'),
  dataDeletedAt: IsoDateTime.nullable().describe(
    'When participant data was deleted because the retention period ended; empty if not.',
  ),
  createdBy: Id.describe('Researcher who created the study.'),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  synthetic: z.boolean().describe('True for demo data made by the seed script.'),
});
export type Study = z.infer<typeof Study>;

export const Condition = z.object({
  id: Id.describe('Condition id.'),
  studyId: Id.describe('Study the condition belongs to.'),
  name: z.string().min(1).max(100).describe('Condition name.'),
  support: SupportConfig.describe('Support participants get in this condition.'),
  groupSize: z
    .number()
    .int()
    .min(1)
    .max(GROUP_SIZE_MAX)
    .describe('1 for solo work, 2 or more for groups.'),
  collaboration: CollaborationConfig.describe('Chat and collaboration scripts (groups only).'),
  createdAt: IsoDateTime.describe('When the condition was created.'),
  synthetic: z.boolean().describe('True for demo data made by the seed script.'),
});
export type Condition = z.infer<typeof Condition>;

export const ParticipantCode = z
  .string()
  .regex(/^[PT]\d{3,}$/)
  .describe(
    'Short pseudonymous code, numbered per study: P001, P002, … for participants, T001, … for test participants.',
  );

const personalChars = `[${JOIN_CODE_ALPHABET}]{4}`;

/** A participant's personal code for coming back, such as K7MP-4QXT. Only its hash is stored. */
export const PersonalCode = z
  .string()
  .regex(new RegExp(`^${personalChars}-${personalChars}$`))
  .describe('Code a participant keeps to come back for later sessions.');
export type PersonalCode = z.infer<typeof PersonalCode>;

/** A personal code as typed: case, spaces and the hyphen do not matter. */
export const PersonalCodeInput = z
  .string()
  .max(40)
  .transform((text) => {
    const chars = text.toUpperCase().replace(/[\s-]/g, '');
    return chars.length === 8 ? `${chars.slice(0, 4)}-${chars.slice(4)}` : chars;
  })
  .pipe(
    z
      .string()
      .regex(
        new RegExp(`^${personalChars}-${personalChars}$`),
        'A personal code has eight letters and digits, such as K7MP-4QXT.',
      ),
  );

export const ParticipantAssignment = z.object({
  method: AssignmentMethod,
  block: z
    .number()
    .int()
    .min(1)
    .nullable()
    .describe('Block the participant was drawn from (block method); empty otherwise.'),
  at: IsoDateTime.describe('When the participant was assigned.'),
});

export const Participant = z.object({
  id: Id.describe('Pseudonymous participant id.'),
  studyId: Id.describe('Study the participant joined.'),
  code: ParticipantCode,
  conditionId: Id.nullable().describe(
    'Condition the participant is assigned to; empty for a code made in advance and not used yet.',
  ),
  assignment: ParticipantAssignment.nullable().describe(
    'How and when the participant was assigned; empty until assigned.',
  ),
  isTest: z.boolean().describe('True for researchers trying the study; leave out of analyses.'),
  team: z
    .number()
    .int()
    .min(1)
    .nullable()
    .describe(
      'Team made by the researchers, who work together (manual group formation); empty otherwise.',
    ),
  createdAt: IsoDateTime.describe('When the participant joined, or their code was made.'),
  joinedAt: IsoDateTime.nullable().describe(
    'When the participant gave consent and joined; empty for a code not used yet.',
  ),
  withdrawnAt: IsoDateTime.nullable().describe('When the participant withdrew; empty if not.'),
  dataDeletedAt: IsoDateTime.nullable().describe(
    'When the participant’s sessions and events were deleted; empty if they are kept.',
  ),
  synthetic: z.boolean().describe('True for demo data made by the seed script.'),
});
export type Participant = z.infer<typeof Participant>;

export const ConsentChoices = z
  .object({
    mouse: z.boolean().optional().describe('Agreed to mouse features; empty if not offered.'),
    face: z.boolean().optional().describe('Agreed to webcam features; empty if not offered.'),
  })
  .describe('One choice per optional signal the study offered.');
export type ConsentChoices = z.infer<typeof ConsentChoices>;

export const ConsentRecord = z.object({
  id: Id.describe('Consent record id.'),
  studyId: Id.describe('Study the consent is for.'),
  participantId: Id.describe('Participant who gave it.'),
  version: z.number().int().min(1).describe('Consent text version the participant saw.'),
  sha256: Sha256.describe('SHA-256 of the consent text the participant saw.'),
  choices: ConsentChoices,
  givenAt: IsoDateTime.describe('When consent was given.'),
  withdrawnAt: IsoDateTime.nullable().describe('When consent was withdrawn; empty if not.'),
});
export type ConsentRecord = z.infer<typeof ConsentRecord>;

export const SessionClient = z.object({
  browser: z.string().max(60).describe('Browser name and major version, such as Chrome 142.'),
  os: z.string().max(60).describe('Operating system, such as macOS or Windows.'),
  viewportWidth: z
    .number()
    .int()
    .min(0)
    .max(100_000)
    .meta({ description: 'Window width.', unit: 'px' }),
  viewportHeight: z
    .number()
    .int()
    .min(0)
    .max(100_000)
    .meta({ description: 'Window height.', unit: 'px' }),
  timezoneOffsetMin: z.number().int().min(-900).max(900).meta({
    description: 'Minutes to add to local time to get UTC, as JavaScript reports it.',
    unit: 'min',
  }),
  language: z.string().max(35).describe('Browser language, such as fi-FI.'),
});
export type SessionClient = z.infer<typeof SessionClient>;

export const SessionStatus = z.enum(['active', 'ended']);
export const SessionEndReason = z
  .enum(['finished', 'left', 'timeout', 'withdrawn'])
  .describe(
    'finished: all tasks passed. left: ended before that. timeout: closed by the server after inactivity. withdrawn: the participant withdrew.',
  );

export const Session = z.object({
  id: Id.describe('Session id.'),
  studyId: Id.describe('Study the session belongs to.'),
  participantId: Id.describe('Participant of the session.'),
  conditionId: Id.describe('Condition the session ran under.'),
  groupId: Id.nullable().describe(
    'Group the session was worked in (see groups.csv); empty for solo sessions and until the group forms.',
  ),
  groupState: GroupState.nullable(),
  index: z
    .number()
    .int()
    .min(1)
    .describe('Scheduled session this is: 1 for the first session of the study’s schedule.'),
  attempt: z
    .number()
    .int()
    .min(1)
    .describe('Attempt at the scheduled session: 2 or more if an earlier attempt timed out.'),
  status: SessionStatus.describe('active or ended.'),
  startedAt: IsoDateTime.describe('When the session started (server time).'),
  endedAt: IsoDateTime.nullable().describe(
    'When the session ended (server time); empty if not ended.',
  ),
  endReason: SessionEndReason.nullable(),
  lastSeenAt: IsoDateTime.describe('Last time the server received anything from the session.'),
  tasks: z
    .array(z.object({ id: TaskId, version: TaskVersion }))
    .describe('Tasks of the session and the exact version of each.'),
  client: SessionClient,
  rejectedEvents: z.number().int().min(0).describe('Events of the session the server refused.'),
  synthetic: z.boolean().describe('True for demo data made by the seed script.'),
});
export type Session = z.infer<typeof Session>;

export const ResearcherRole = z
  .enum(['admin', 'researcher', 'viewer'])
  .describe(
    'admin: everything, including accounts. researcher: studies and exports. viewer: read only.',
  );
export type ResearcherRole = z.infer<typeof ResearcherRole>;

export const Researcher = z.object({
  id: Id,
  email: z.email().max(254),
  name: z.string().min(1).max(100),
  role: ResearcherRole,
  createdAt: IsoDateTime,
  disabledAt: IsoDateTime.nullable(),
  /** Logged in with a one-time password: must choose their own before anything else. */
  mustChangePassword: z.boolean(),
});
export type Researcher = z.infer<typeof Researcher>;
