import { z } from 'zod';

import { CheckinConfig } from './checkins';
import { Id, IsoDateTime } from './ids';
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
});
export type Signals = z.infer<typeof Signals>;

export const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const ConsentVersion = z.object({
  version: z.number().int().min(1).describe('Consent text version, counting from 1.'),
  text: z.string().min(1).max(20_000).describe('Consent text in Markdown, exactly as shown.'),
  sha256: Sha256.describe('SHA-256 of the text, proving which exact text was shown.'),
  publishedAt: IsoDateTime.describe('When this version was saved.'),
});
export type ConsentVersion = z.infer<typeof ConsentVersion>;

export const Study = z.object({
  id: Id.describe('Study id.'),
  title: z.string().min(1).max(200).describe('Study title.'),
  description: z.string().max(5_000).describe('Description for researchers.'),
  mode: StudyMode,
  status: StudyStatus,
  joinCode: JoinCode,
  signals: Signals.describe('Optional signals the study collects (lab mode only).'),
  consentVersions: z
    .array(ConsentVersion)
    .min(1)
    .describe('Every consent text the study has used; the last is current.'),
  checkins: CheckinConfig,
  taskIds: z.array(TaskId).max(50).describe('Tasks of the study, in order.'),
  retentionDays: z
    .number()
    .int()
    .min(1)
    .nullable()
    .describe('Days to keep data after the study closes; empty means no limit set.'),
  createdBy: Id.describe('Researcher who created the study.'),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  synthetic: z.boolean().describe('True for demo data made by the seed script.'),
});
export type Study = z.infer<typeof Study>;

export const SupportType = z
  .enum(['none', 'scripted', 'llm'])
  .describe(
    'none: triggers are only logged. scripted: researcher-written text. llm: generated text.',
  );

export const Condition = z.object({
  id: Id.describe('Condition id.'),
  studyId: Id.describe('Study the condition belongs to.'),
  name: z.string().min(1).max(100).describe('Condition name.'),
  support: z.object({ type: SupportType }).describe('Support participants get in this condition.'),
  groupSize: z.number().int().min(1).max(10).describe('1 for solo work, 2 or more for groups.'),
  createdAt: IsoDateTime.describe('When the condition was created.'),
  synthetic: z.boolean().describe('True for demo data made by the seed script.'),
});
export type Condition = z.infer<typeof Condition>;

export const ParticipantCode = z
  .string()
  .regex(/^P\d{3,}$/)
  .describe('Short pseudonymous code, numbered per study: P001, P002, …');

export const Participant = z.object({
  id: Id.describe('Pseudonymous participant id.'),
  studyId: Id.describe('Study the participant joined.'),
  code: ParticipantCode,
  conditionId: Id.describe('Condition the participant is assigned to.'),
  isTest: z.boolean().describe('True for researchers trying the study; leave out of analyses.'),
  createdAt: IsoDateTime.describe('When the participant joined.'),
  withdrawnAt: IsoDateTime.nullable().describe('When the participant withdrew; empty if not.'),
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
  .enum(['finished', 'left', 'timeout'])
  .describe(
    'finished: all tasks passed. left: ended before that. timeout: closed by the server after inactivity.',
  );

export const Session = z.object({
  id: Id.describe('Session id.'),
  studyId: Id.describe('Study the session belongs to.'),
  participantId: Id.describe('Participant of the session.'),
  conditionId: Id.describe('Condition the session ran under.'),
  groupId: Id.nullable().describe('Group id for group sessions; empty for solo sessions.'),
  index: z.number().int().min(1).describe('Session number for this participant: 1 for the first.'),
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
});
export type Researcher = z.infer<typeof Researcher>;
