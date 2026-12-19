/**
 * The demo study and its synthetic participants, as MongoDB documents; with the same simulation,
 * the lab demo and the larger training-data studies that course-v1 and lab-v1 were trained on.
 */
import type {
  CheckinConfig,
  ConsentChoices,
  EstimationSettings,
  QuestionnaireAnswer,
  SessionClient,
  StudyStatus,
  SupportConfig,
} from '@tunnelma/shared';
import {
  ClientEvent,
  DEFAULT_ASSIGNMENT,
  DEFAULT_CHECKIN_CONFIG,
  DEFAULT_COLLABORATION,
  DEFAULT_GROUPING,
  DEFAULT_SUPPORT,
  QUESTIONNAIRE_TEMPLATES,
  SCHEMA_VERSION,
  newId,
  slugFrom,
} from '@tunnelma/shared';
import type { TaskSource } from '@tunnelma/tasks';

import type {
  AllocationDoc,
  AuditDoc,
  Collections,
  ConditionDoc,
  ConsentDoc,
  EventDoc,
  ParticipantDoc,
  QuestionnaireDoc,
  SessionDoc,
  StudyDoc,
  TaskSetDoc,
} from '../../src/db';
import { toEventDoc } from '../../src/db/mappers';
import { blockOrder, blockSizeOf } from '../../src/services/assignment';
import { studySlug, taskSetSlug } from '../../src/services/slugs';
import { sha256 } from '../../src/services/studies';
import { hashToken, newToken } from '../../src/services/tokens';
import { Random } from './random';
import type { Persona, Profile, RunPython, SimResult, Timed } from './simulate';
import { simulate } from './simulate';
import { addSupport } from './support';

export const DEMO_JOIN_CODE = 'TRYME2';
/** The demo study's link name, unless a real study already has it (then a number is added). */
export const DEMO_SLUG = 'demo-introductory-python';
export const SEED = 20_261_211;

/** The scheduled sessions: three tasks, then two and two, in order of difficulty. */
export const DEMO_SESSIONS: { title: string; tasks: string[] }[] = [
  { title: 'Basics', tasks: ['py-variables', 'py-conditionals', 'py-loops'] },
  { title: 'Functions and lists', tasks: ['py-functions', 'py-lists'] },
  { title: 'Strings and debugging', tasks: ['py-strings', 'py-debugging'] },
];
export const DEMO_TASKS = DEMO_SESSIONS.flatMap((s) => s.tasks);

/** General hints of the scripted condition, given once a task has no hints of its own left. */
const TEMPLATES = [
  'Read the error message from the bottom up: the last line says what went wrong, and the line number says where.',
  'Work through the example in the task by hand, then add a `print` to your code to see where it starts to differ.',
];

/** A participant of the demo, in the order they joined. */
export interface DemoPlan {
  profile: Profile;
  /**
   * One entry per session they start, with its special cases (see Persona). A session that times
   * out is started again; anything else moves them on to the next scheduled session.
   */
  sessions: Omit<Persona, 'profile' | 'clockOffsetMs'>[];
  /** Server time minus device time, the same in every session. */
  clockOffsetMs?: number;
  /** Does not answer the questionnaires after their last session. */
  skipsQuestionnaires?: boolean;
  /** Withdraws the day after their last session; the sweep then deletes their data. */
  withdraws?: boolean;
  /** In a lab study: the signals they do not agree to. */
  declines?: ('face' | 'mouse')[];
}

const ALL: DemoPlan['sessions'] = [{}, {}, {}];

/** One of each special case, so the demo shows them all; five drop out before the end. */
export const PLANS: DemoPlan[] = [
  { profile: 'fluent', sessions: ALL },
  { profile: 'steady', sessions: ALL },
  { profile: 'struggling', sessions: [{ closeAt: 1 }, {}, {}, {}] },
  { profile: 'steady', sessions: [{ reloadAt: 1 }, {}, {}] },
  { profile: 'fluent', sessions: ALL, clockOffsetMs: 93_412 },
  { profile: 'struggling', sessions: [{}] },
  { profile: 'steady', sessions: [{ offlineAt: 1 }, {}] },
  { profile: 'fluent', sessions: ALL, skipsQuestionnaires: true },
  { profile: 'struggling', sessions: ALL },
  { profile: 'steady', sessions: [{}], withdraws: true },
  { profile: 'steady', sessions: ALL },
  { profile: 'fluent', sessions: [{}, { reloadAt: 0 }, {}] },
  { profile: 'struggling', sessions: [{}, {}] },
  { profile: 'steady', sessions: ALL },
  { profile: 'fluent', sessions: [{}] },
  { profile: 'steady', sessions: [{}, { offlineAt: 0 }, {}] },
];

const CONSENT_TEXT = `## Demo study

This is a demo of Tunnelma. The sessions in it were made up by the seed script; none of them
comes from a real person.

You can join it with the code ${DEMO_JOIN_CODE} to try the student side. What you do here is
recorded like in a real study, but it is **not research data** and is deleted whenever the demo
data is made again (\`pnpm seed --reset\`).

You join with the code only: no name or email. Please do not type anything personal into the
editor.`;

const CLIENTS: Omit<SessionClient, 'viewportWidth' | 'viewportHeight' | 'language'>[] = [
  { browser: 'Chrome 142', os: 'Windows', timezoneOffsetMin: -120 },
  { browser: 'Chrome 141', os: 'macOS', timezoneOffsetMin: -120 },
  { browser: 'Firefox 145', os: 'Linux', timezoneOffsetMin: -120 },
  { browser: 'Safari 26', os: 'macOS', timezoneOffsetMin: -120 },
  { browser: 'Edge 142', os: 'Windows', timezoneOffsetMin: -120 },
  { browser: 'Chrome 142', os: 'ChromeOS', timezoneOffsetMin: -60 },
];
const VIEWPORTS: [number, number][] = [
  [1920, 947],
  [1536, 730],
  [1440, 789],
  [1366, 633],
  [2560, 1271],
];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** What one synthetic study is made of; the simulation and everything else is shared. */
export interface DemoSpec {
  title: string;
  slug: string;
  joinCode: string;
  description: string;
  consentText: string;
  status: Extract<StudyStatus, 'active' | 'closed'>;
  seed: number;
  plans: DemoPlan[];
  checkins: CheckinConfig;
  /** Task sets for its sessions (the demo), or sessions listed without one. */
  taskSets: boolean;
  questionnaires: boolean;
  /** First sessions start this many days before now, this many participants a day. */
  daysAgo: number;
  perDay: number;
  /** A lab study with these signals; a course study without. */
  signals?: { face: boolean; mouse: boolean };
  /** Scheduled sessions, from the first of DEMO_SESSIONS (default all three). */
  sessions?: number;
  estimation?: EstimationSettings;
}

export const DEMO_SPEC: DemoSpec = {
  title: 'Demo: introductory Python',
  slug: DEMO_SLUG,
  joinCode: DEMO_JOIN_CODE,
  description:
    'Made-up sessions from the seed script, for trying the researcher pages. Join with the code to try the student side.',
  consentText: CONSENT_TEXT,
  status: 'active',
  seed: SEED,
  plans: PLANS,
  checkins: { ...DEFAULT_CHECKIN_CONFIG, sliders: true },
  taskSets: true,
  questionnaires: true,
  daysAgo: 13,
  perDay: 4,
};

export const TRAINING_JOIN_CODE = 'FEAT26';
export const TRAINING_PARTICIPANTS = 96;

/**
 * The data course-v1 is trained on (`pnpm seed --training-data`): 96 participants, a third of each
 * profile, all three sessions, check-ins every two minutes or so. Closed, so nobody joins it.
 */
export const TRAINING_SPEC: DemoSpec = {
  title: 'Demo: estimation training data',
  slug: 'demo-estimation-training-data',
  joinCode: TRAINING_JOIN_CODE,
  description:
    'Made-up sessions from the seed script, for training and checking state estimation models. Export it and run pnpm ml:dataset.',
  consentText: `## Training data

The sessions in this study were made up by the seed script, to train the demo state estimation
model course-v1. None of them comes from a real person. The study is closed.`,
  status: 'closed',
  seed: 20_261_218,
  plans: Array.from({ length: TRAINING_PARTICIPANTS }, (_, i) => ({
    profile: (['fluent', 'steady', 'struggling'] as const)[i % 3] ?? 'steady',
    sessions: ALL,
  })),
  checkins: { ...DEFAULT_CHECKIN_CONFIG, intervalSec: 120, jitterSec: 20, minGapSec: 60 },
  taskSets: false,
  questionnaires: false,
  daysAgo: 20,
  perDay: 16,
};

export const LAB_JOIN_CODE = 'CAMERA';

/**
 * The lab demo: one session each, webcam and mouse features on. Two participants decline the
 * webcam and one the mouse, as people do. Open, so the camera check can be tried with the code.
 */
export const LAB_DEMO_SPEC: DemoSpec = {
  title: 'Demo: lab session',
  slug: 'demo-lab-session',
  joinCode: LAB_JOIN_CODE,
  description:
    'Made-up lab sessions from the seed script, with webcam and mouse features. Join with the code to try the camera check.',
  consentText: `## Lab demo

This is a demo of a Tunnelma lab study. The sessions in it were made up by the seed script; none of
them comes from a real person.

You can join it with the code ${LAB_JOIN_CODE} to try the student side, with the camera check. If
you agree to webcam features, your browser computes numbers from the camera picture every 5
seconds; the picture itself is never saved or sent. What you do here is **not research data** and
is deleted whenever the demo data is made again (\`pnpm seed --reset\`).`,
  status: 'active',
  seed: 20_261_220,
  plans: [
    { profile: 'fluent', sessions: [{}] },
    { profile: 'struggling', sessions: [{}] },
    { profile: 'steady', sessions: [{}] },
    { profile: 'steady', sessions: [{}], declines: ['face'] },
    { profile: 'struggling', sessions: [{}] },
    { profile: 'fluent', sessions: [{}], declines: ['mouse'] },
    { profile: 'steady', sessions: [{ reloadAt: 1 }] },
    { profile: 'struggling', sessions: [{}], declines: ['face'] },
    { profile: 'fluent', sessions: [{}] },
    { profile: 'steady', sessions: [{}] },
  ],
  checkins: { ...DEFAULT_CHECKIN_CONFIG, intervalSec: 150, jitterSec: 30 },
  taskSets: false,
  questionnaires: false,
  daysAgo: 6,
  perDay: 4,
  signals: { face: true, mouse: true },
  sessions: 1,
};

export const LAB_TRAINING_JOIN_CODE = 'SENS26';

/**
 * The data lab-v1 is trained on (`pnpm seed --training-data`): like the course training data, with
 * webcam and mouse windows from every participant. Closed, so nobody joins it.
 */
export const LAB_TRAINING_SPEC: DemoSpec = {
  ...TRAINING_SPEC,
  title: 'Demo: lab training data',
  slug: 'demo-lab-training-data',
  joinCode: LAB_TRAINING_JOIN_CODE,
  description:
    'Made-up lab sessions from the seed script, with webcam and mouse features, for training lab models. Export it and run pnpm ml:dataset --lab.',
  consentText: `## Lab training data

The sessions in this study were made up by the seed script, to train the demo state estimation
model lab-v1. None of them comes from a real person, and no camera was used: the webcam and mouse
features are invented from the same hidden strain as the runs and check-ins. The study is closed.`,
  seed: 20_261_221,
  signals: { face: true, mouse: true },
};

export interface DemoSession {
  session: SessionDoc;
  events: EventDoc[];
  persona: Persona;
  sim: SimResult;
  triggers: number;
  hints: number;
}

export interface DemoParticipant {
  plan: DemoPlan;
  participant: ParticipantDoc;
  consent: ConsentDoc;
  /** Empty for the participant who withdrew: the sweep deleted them. */
  sessions: DemoSession[];
}

export interface Demo {
  taskSets: TaskSetDoc[];
  study: StudyDoc;
  conditions: ConditionDoc[];
  questionnaires: QuestionnaireDoc[];
  /** The blocks the participants were assigned from, so people who try the demo go on after them. */
  allocations: AllocationDoc[];
  participants: DemoParticipant[];
  audit: AuditDoc[];
}

/** Builds the whole demo. `now` places the sessions on the 13 days before it. */
export function buildDemo(options: {
  researcherId: string;
  tasks: Map<string, TaskSource>;
  run: RunPython;
  now: Date;
  spec?: DemoSpec;
}): Demo {
  const spec = options.spec ?? DEMO_SPEC;
  const random = new Random(spec.seed);
  const lab = spec.signals ?? null;
  const scheduledSessions = DEMO_SESSIONS.slice(0, spec.sessions ?? DEMO_SESSIONS.length);
  const taskOf = (id: string): TaskSource => {
    const task = options.tasks.get(id);
    if (!task) throw new Error(`Task ${id} is missing.`);
    return task;
  };
  const firstDay = Math.floor(options.now.getTime() / DAY) * DAY - spec.daysAgo * DAY;
  const createdAt = new Date(firstDay - DAY + 10 * HOUR);
  const synthetic = true;

  const taskSets = (spec.taskSets ? scheduledSessions : []).map((s, i): TaskSetDoc => ({
    _id: newId(createdAt.getTime()),
    slug: slugFrom(`Demo ${String(i + 1)} ${s.title}`, 'task-set'),
    title: `Demo ${String(i + 1)}: ${s.title.toLowerCase()}`,
    description: `The tasks of session ${String(i + 1)} of the demo study.`,
    taskIds: s.tasks,
    createdBy: null,
    createdAt,
    updatedAt: createdAt,
    archivedAt: null,
  }));
  const studyId = newId(createdAt.getTime());
  const study: StudyDoc = {
    _id: studyId,
    slug: spec.slug,
    title: spec.title,
    description: spec.description,
    mode: lab ? 'lab' : 'course',
    language: 'en',
    status: spec.status,
    joinCode: spec.joinCode,
    signals: { mouse: lab?.mouse ?? false, face: lab?.face ?? false, faceBlendshapes: false },
    consentVersions: [
      {
        version: 1,
        text: spec.consentText,
        sha256: sha256(spec.consentText),
        publishedAt: createdAt,
      },
    ],
    checkins: spec.checkins,
    schedule: scheduledSessions.map((s, i) => ({
      title: s.title,
      taskSetId: taskSets[i]?._id ?? null,
      opensAt: null,
      minGapHours: i === 0 ? null : 24,
      tasks: s.tasks.map((id) => ({ id, version: taskOf(id).version })),
    })),
    assignment: DEFAULT_ASSIGNMENT,
    grouping: DEFAULT_GROUPING,
    llm: null,
    estimation: spec.estimation ?? null,
    retentionDays: null,
    openedAt: createdAt,
    closedAt: spec.status === 'closed' ? options.now : null,
    dataDeletedAt: null,
    createdBy: options.researcherId,
    createdAt,
    updatedAt: createdAt,
    synthetic,
  };
  const condition = (name: string, support: SupportConfig): ConditionDoc => ({
    _id: newId(createdAt.getTime()),
    studyId,
    name,
    support,
    groupSize: 1,
    collaboration: DEFAULT_COLLABORATION,
    createdAt,
    synthetic,
  });
  const conditions = [
    condition('No support', { ...DEFAULT_SUPPORT, type: 'none' }),
    condition('Scripted hints', { ...DEFAULT_SUPPORT, type: 'scripted', templates: TEMPLATES }),
  ];
  const templates = spec.questionnaires ? QUESTIONNAIRE_TEMPLATES : [];
  const questionnaires = templates.map((template, order): QuestionnaireDoc => ({
    _id: newId(createdAt.getTime()),
    studyId,
    title: template.questionnaire.title,
    when: template.questionnaire.when,
    sessions: template.questionnaire.sessions,
    order,
    versions: [
      {
        version: 1,
        instructions: template.questionnaire.instructions,
        items: template.questionnaire.items,
        publishedAt: createdAt,
      },
    ],
    createdAt,
    updatedAt: createdAt,
    synthetic,
  }));
  const [tlx, acceptance] = questionnaires;
  if (spec.questionnaires && (!tlx || !acceptance)) {
    throw new Error('The questionnaire templates are missing.');
  }

  // Block randomisation, as the API does it: each block holds each condition equally often.
  const blockSize = blockSizeOf(study.assignment, conditions.length);
  const allocations = Array.from(
    { length: Math.ceil(spec.plans.length / blockSize) },
    (_, i): AllocationDoc => ({
      _id: `${studyId}:real:${String(i + 1)}`,
      studyId,
      pool: 'real',
      block: i + 1,
      order: blockOrder(
        conditions.map((c) => c._id),
        blockSize,
        (n) => random.int(0, n - 1),
      ),
      next: Math.min(blockSize, spec.plans.length - i * blockSize),
    }),
  );

  const audit: AuditDoc[] = [];
  const participants = spec.plans.map((plan, index): DemoParticipant => {
    const block = Math.floor(index / blockSize);
    const conditionId = allocations[block]?.order[index % blockSize] ?? '';
    const support = conditions.find((c) => c._id === conditionId)?.support ?? DEFAULT_SUPPORT;
    // First sessions on the first four days, in the morning or the afternoon (UTC).
    let startMs =
      firstDay +
      Math.floor(index / spec.perDay) * DAY +
      (index % 2 ? 12 : 8) * HOUR +
      random.int(0, 150) * MINUTE +
      random.int(0, 59_999);
    const joinedAt = new Date(startMs - random.between(60_000, 200_000));
    const participantId = newId(joinedAt.getTime());
    const code = `P${String(index + 1).padStart(3, '0')}`;
    // One choice per signal the study offers.
    const choices: ConsentChoices = {
      ...(lab?.face && { face: !plan.declines?.includes('face') }),
      ...(lab?.mouse && { mouse: !plan.declines?.includes('mouse') }),
    };
    const [width, height] = random.pick(VIEWPORTS);
    const client: SessionClient = {
      ...random.pick(CLIENTS),
      viewportWidth: width,
      viewportHeight: height,
      language: random.weighted({ 'fi-FI': 5, 'en-US': 2, 'en-GB': 1, 'sv-FI': 1 }),
    };

    const sessions: DemoSession[] = [];
    let sessionIndex = 1;
    let attempt = 1;
    for (const [k, special] of plan.sessions.entries()) {
      const scheduled = scheduledSessions[sessionIndex - 1];
      if (!scheduled) break;
      const tasks = scheduled.tasks.map(taskOf);
      const sessionId = newId(startMs);
      const persona: Persona = {
        profile: plan.profile,
        ...special,
        ...(plan.clockOffsetMs !== undefined && { clockOffsetMs: plan.clockOffsetMs }),
      };
      const sim = simulate({
        persona,
        tasks,
        checkins: study.checkins,
        random,
        run: options.run,
        startMs,
        sessionIndex,
        ...(lab && {
          signals: {
            face: choices.face === true,
            mouse: choices.mouse === true,
            // Their own stream, so the rest of the demo stays the same with or without signals.
            random: new Random(spec.seed + 7_919 * (index + 1) + sessionIndex),
          },
        }),
      });
      const supported = addSupport({
        sim,
        support,
        tasks,
        checkins: study.checkins,
        session: { _id: sessionId, startedAt: new Date(startMs) },
        profile: plan.profile,
        random,
      });
      const ids = { studyId, sessionId, participantId };
      const full: SimResult = { ...sim, events: supported.events };
      const work = stamp(full, ids, startMs);
      const lastSeen = Math.max(...work.map((e) => e.serverTs.getTime()));
      const ended = sim.ending === 'timeout' ? lastSeen : lastSeen + random.between(150, 600);

      // Questionnaires follow a finished session: the workload one after each, and the
      // acceptance one after the last.
      const answered: Timed[] = [];
      const last = k === plan.sessions.length - 1;
      if (tlx && acceptance && sim.ending === 'finished' && !(plan.skipsQuestionnaires && last)) {
        let at = ended - startMs + random.between(1_000, 4_000);
        const due = sessionIndex === scheduledSessions.length ? [tlx, acceptance] : [tlx];
        for (const q of due) {
          const durationMs = Math.round(random.between(35_000, 150_000));
          at += durationMs + random.between(200, 900);
          answered.push({
            at,
            type: 'questionnaire.response',
            payload: {
              questionnaireId: q._id,
              version: 1,
              when: q.when,
              answers:
                q === tlx
                  ? workload(full.events, plan.profile, random)
                  : acceptanceAnswers(participantEvents(sessions, full.events), random),
              durationMs,
            },
            serverAt: at,
          });
        }
      }
      const events = [...work, ...stamp({ ...sim, events: answered }, ids, startMs)];

      sessions.push({
        persona,
        sim: full,
        events,
        triggers: supported.triggers,
        hints: supported.hints,
        session: {
          _id: sessionId,
          studyId,
          participantId,
          conditionId,
          groupId: null,
          groupState: null,
          index: sessionIndex,
          attempt,
          status: 'ended',
          startedAt: new Date(startMs),
          endedAt: new Date(ended),
          endReason: sim.ending,
          lastSeenAt: new Date(sim.ending === 'timeout' ? lastSeen : ended),
          tasks: tasks.map((t) => ({ id: t.id, version: t.version })),
          rejectedEvents: 0,
          client,
          synthetic,
        },
      });

      if (sim.ending === 'timeout') {
        // Back a few hours later: the server has ended the silent session, so this is attempt 2.
        attempt += 1;
        startMs = ended + random.between(3, 6) * HOUR;
      } else {
        sessionIndex += 1;
        attempt = 1;
        const nextDay = Math.floor(ended / DAY) * DAY + random.int(2, 4) * DAY;
        startMs = nextDay + random.between(8, 16) * HOUR;
      }
    }

    let withdrawnAt: Date | null = null;
    let dataDeletedAt: Date | null = null;
    if (plan.withdraws) {
      const lastEnd = Math.max(...sessions.map((s) => s.session.endedAt?.getTime() ?? 0));
      withdrawnAt = new Date(lastEnd + DAY + random.between(0, 4 * HOUR));
      dataDeletedAt = new Date(withdrawnAt.getTime() + random.between(10_000, 10 * MINUTE));
      const target = { kind: 'participant' as const, id: participantId, label: code };
      const events = sessions.reduce((n, s) => n + s.events.length, 0);
      audit.push(
        {
          _id: newId(withdrawnAt.getTime()),
          at: withdrawnAt,
          actorId: null,
          action: 'participant.withdraw',
          studyId,
          target,
          details: 'by the participant',
        },
        {
          _id: newId(dataDeletedAt.getTime()),
          at: dataDeletedAt,
          actorId: null,
          action: 'participant.data_deleted',
          studyId,
          target,
          details: `withdrawn; ${String(events)} events and ${String(sessions.length)} sessions deleted`,
        },
      );
    }

    return {
      plan,
      sessions: plan.withdraws ? [] : sessions,
      participant: {
        _id: participantId,
        studyId,
        code,
        conditionId,
        assignment: { method: 'block', block: block + 1, at: joinedAt },
        tokenHashes: [hashToken(newToken())], // nobody holds the token
        personalCodeHash: null,
        isTest: false,
        team: null,
        createdAt: joinedAt,
        joinedAt,
        withdrawnAt,
        dataDeletedAt,
        synthetic,
      },
      consent: {
        _id: newId(joinedAt.getTime()),
        studyId,
        participantId,
        version: 1,
        sha256: sha256(spec.consentText),
        choices,
        givenAt: joinedAt,
        withdrawnAt,
      },
    };
  });

  return { taskSets, study, conditions, questionnaires, allocations, participants, audit };
}

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

/** Share of runs that failed, as the support rules judge them. */
function failedShare(events: readonly Timed[]): number {
  const passed = new Set(
    events.flatMap((e) =>
      e.type === 'test.result' && e.payload.total > 0 && e.payload.passed === e.payload.total
        ? [e.payload.runId]
        : [],
    ),
  );
  const runs = events.flatMap((e) => (e.type === 'code.run' ? [e.payload] : []));
  if (runs.length === 0) return 0;
  return runs.filter((r) => r.status !== 'ok' || !passed.has(r.runId)).length / runs.length;
}

/** Raw NASA-TLX answers that follow how the session went. */
function workload(
  events: readonly Timed[],
  profile: Profile,
  random: Random,
): QuestionnaireAnswer[] {
  const strain = clamp(
    { fluent: 0.15, steady: 0.35, struggling: 0.55 }[profile] +
      0.5 * failedShare(events) +
      random.normal(0, 0.1),
    0,
    1,
  );
  const scale = (base: number, sd = 10): number =>
    clamp(Math.round((base + random.normal(0, sd)) / 5) * 5, 0, 100);
  return [
    { itemId: 'mental', value: scale(30 + 50 * strain) },
    { itemId: 'physical', value: scale(5 + 15 * strain, 5) },
    { itemId: 'temporal', value: scale(20 + 40 * strain) },
    { itemId: 'performance', value: scale(10 + 40 * strain) },
    { itemId: 'effort', value: scale(30 + 45 * strain) },
    { itemId: 'frustration', value: scale(10 + 65 * strain, 12) },
  ];
}

/** Every event of a participant so far: their earlier sessions and this one. */
function participantEvents(earlier: readonly DemoSession[], current: readonly Timed[]): Timed[] {
  return [...earlier.flatMap((s) => s.sim.events), ...current];
}

/**
 * Acceptance answers on 1–7: usefulness follows how the hints were rated, ease of use how the
 * runs went, and intention both.
 */
function acceptanceAnswers(events: readonly Timed[], random: Random): QuestionnaireAnswer[] {
  const ratings = events.flatMap((e) => (e.type === 'hint.rated' ? [e.payload.rating] : []));
  const helpful = ratings.filter((r) => r === 'helpful').length;
  const balance = ratings.length > 0 ? (2 * helpful - ratings.length) / ratings.length : 0;
  const useful = 4.2 + 1.2 * balance;
  const easy = 5.6 - 2 * failedShare(events);
  const point = (base: number): number => clamp(Math.round(base + random.normal(0, 0.8)), 1, 7);
  return [
    { itemId: 'pu-1', value: point(useful) },
    { itemId: 'pu-2', value: point(useful) },
    { itemId: 'pu-3', value: point(useful - 0.3) },
    { itemId: 'peou-1', value: point(easy) },
    { itemId: 'peou-2', value: point(easy + 0.2) },
    { itemId: 'peou-3', value: point(easy) },
    { itemId: 'bi-1', value: point((useful + easy) / 2) },
    { itemId: 'bi-2', value: point((useful + easy) / 2 - 0.3) },
  ];
}

/**
 * Turns simulated events into stored ones: the envelope as the browser fills it (device clock,
 * the latest clock offset estimate, the page load and its sequence number) and the time the
 * server received them (the uploader sends every 2 s, and holds events while offline). Events
 * the server made carry its own time instead. Every event is checked against the schema.
 */
export function stamp(
  sim: Pick<SimResult, 'events' | 'loads' | 'offline' | 'clockOffsetMs' | 'rttMs'>,
  ids: { studyId: string; sessionId: string; participantId: string },
  startMs: number,
  /** Group work: the group's id, carried by browser events from session time `from` on. */
  group?: { id: string; from: number },
): EventDoc[] {
  let estimate: number | undefined;
  let load = 0;
  const pages = sim.loads.map((at) => ({
    id: newId(Math.floor(startMs + at - sim.clockOffsetMs)),
    seq: 0,
  }));
  return sim.events.map((timed) => {
    while (load < sim.loads.length && timed.at >= (sim.loads[load] ?? Infinity)) {
      estimate = undefined; // a new page has no estimate until its first sync
      load += 1;
    }
    if (timed.serverAt !== undefined) {
      const event = ClientEvent.parse({
        eventId:
          timed.type === 'support.trigger'
            ? timed.payload.triggerId
            : newId(Math.floor(startMs + timed.serverAt)),
        schemaVersion: SCHEMA_VERSION,
        ...ids,
        // The participant's time as far as the server can tell.
        clientTs: new Date(startMs + timed.at).toISOString(),
        clientMono: timed.at,
        type: timed.type,
        payload: timed.payload,
      });
      return toEventDoc(event, new Date(Math.ceil(startMs + timed.serverAt)), true, 'server');
    }
    if (timed.type === 'clock.sync') estimate = timed.payload.estimateMs;
    const page = pages[Math.max(0, load - 1)];
    if (!page) throw new Error('An event before the page loaded.');
    page.seq += 1;
    const deviceMs = startMs + timed.at - sim.clockOffsetMs;
    const event = ClientEvent.parse({
      eventId: newId(Math.floor(deviceMs)),
      schemaVersion: SCHEMA_VERSION,
      ...ids,
      ...(group && timed.at >= group.from && { groupId: group.id }),
      clientTs: new Date(deviceMs).toISOString(),
      clientMono: timed.at,
      pageLoadId: page.id,
      seq: page.seq,
      ...(estimate !== undefined && { clockOffsetMs: estimate }),
      type: timed.type,
      payload: timed.payload,
    });
    const held = sim.offline.find((gap) => timed.at >= gap.from && timed.at < gap.to);
    const sentAt = Math.ceil(((held?.to ?? timed.at) + 1) / 2000) * 2000 + sim.rttMs / 2;
    return toEventDoc(event, new Date(Math.round(startMs + sentAt)), true);
  });
}

export interface Removed {
  studies: number;
  participants: number;
  sessions: number;
  events: number;
}

/**
 * Removes synthetic data: everything marked `synthetic: true`, plus everything inside a
 * synthetic study (such as sessions of people who tried the demo with its join code, and the
 * study's audit log), and the task sets only synthetic studies use. Real studies, their audit
 * logs and researcher accounts are not touched.
 * Events go first, the study last, so an interrupted run can simply be repeated.
 */
export async function removeSynthetic(c: Collections): Promise<Removed> {
  const synthetic = await c.studies
    .find({ synthetic: true }, { projection: { _id: 1, schedule: 1 } })
    .toArray();
  const studyIds = synthetic.map((s) => s._id);
  const setIds = synthetic.flatMap((s) => s.schedule.flatMap((item) => item.taskSetId ?? []));
  const scope = { $or: [{ synthetic: true }, { studyId: { $in: studyIds } }] };
  const participantIds = (
    await c.participants.find(scope, { projection: { _id: 1 } }).toArray()
  ).map((p) => p._id);

  const events = await c.events.deleteMany(scope);
  await c.groupDocs.deleteMany({ studyId: { $in: studyIds } });
  await c.groups.deleteMany(scope);
  const sessions = await c.sessions.deleteMany(scope);
  await c.consents.deleteMany({
    $or: [{ participantId: { $in: participantIds } }, { studyId: { $in: studyIds } }],
  });
  const participants = await c.participants.deleteMany(scope);
  await c.conditions.deleteMany(scope);
  await c.questionnaires.deleteMany(scope);
  await c.allocations.deleteMany({ studyId: { $in: studyIds } });
  await c.audit.deleteMany({ studyId: { $in: studyIds } });
  await c.counters.deleteMany({
    _id: {
      $in: studyIds.flatMap((id) => [
        `participants:${id}`,
        `participants:${id}:test`,
        `groups:${id}`,
      ]),
    },
  });
  const studies = await c.studies.deleteMany({ _id: { $in: studyIds } });
  const kept = await c.studies.distinct('schedule.taskSetId', {
    'schedule.taskSetId': { $in: setIds },
  });
  await c.taskSets.deleteMany({ _id: { $in: setIds.filter((id) => !kept.includes(id)) } });
  return {
    studies: studies.deletedCount,
    participants: participants.deletedCount,
    sessions: sessions.deletedCount,
    events: events.deletedCount,
  };
}

/** Inserts the demo. The participant counter is set so people who try it get P017 onwards. */
export async function insertDemo(c: Collections, demo: Demo): Promise<void> {
  const sessions = demo.participants.flatMap((p) => p.sessions);
  // Real studies and sets keep their slugs; the demo takes the next free ones.
  for (const set of demo.taskSets) set.slug = await taskSetSlug(c, set.slug);
  demo.study.slug = await studySlug(c, demo.study.slug);
  if (demo.taskSets.length > 0) await c.taskSets.insertMany(demo.taskSets);
  await c.studies.insertOne(demo.study);
  await c.conditions.insertMany(demo.conditions);
  if (demo.questionnaires.length > 0) await c.questionnaires.insertMany(demo.questionnaires);
  await c.allocations.insertMany(demo.allocations);
  await c.counters.insertOne({
    _id: `participants:${demo.study._id}`,
    seq: demo.participants.length,
  });
  await c.participants.insertMany(demo.participants.map((p) => p.participant));
  await c.consents.insertMany(demo.participants.map((p) => p.consent));
  await c.sessions.insertMany(sessions.map((s) => s.session));
  await c.events.insertMany(sessions.flatMap((s) => s.events));
  if (demo.audit.length > 0) await c.audit.insertMany(demo.audit);
}
