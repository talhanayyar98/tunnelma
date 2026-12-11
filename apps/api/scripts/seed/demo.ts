/** The demo study and its synthetic participants, as MongoDB documents. */
import type { SessionClient } from '@tunnelma/shared';
import {
  ClientEvent,
  DEFAULT_ASSIGNMENT,
  DEFAULT_CHECKIN_CONFIG,
  DEFAULT_SUPPORT,
  SCHEMA_VERSION,
  newId,
} from '@tunnelma/shared';
import type { TaskSource } from '@tunnelma/tasks';

import type {
  AllocationDoc,
  Collections,
  ConditionDoc,
  ConsentDoc,
  EventDoc,
  ParticipantDoc,
  SessionDoc,
  StudyDoc,
  TaskSetDoc,
} from '../../src/db';
import { toEventDoc } from '../../src/db/mappers';
import { blockSizeOf } from '../../src/services/assignment';
import { sha256 } from '../../src/services/studies';
import { hashToken, newToken } from '../../src/services/tokens';
import { Random } from './random';
import type { Persona, RunPython, SimResult } from './simulate';
import { simulate } from './simulate';

export const DEMO_JOIN_CODE = 'TRYME2';
export const SEED = 20_261_211;

/** In the order of the tasks' difficulty, the debugging task last. */
export const DEMO_TASKS = [
  'py-variables',
  'py-conditionals',
  'py-loops',
  'py-functions',
  'py-lists',
  'py-strings',
  'py-debugging',
];

/** One of each special case, so the demo shows them all. */
export const PERSONAS: Persona[] = [
  { profile: 'fluent' },
  { profile: 'steady' },
  { profile: 'struggling', closeAt: 1 },
  { profile: 'steady', reloadAt: 1 },
  { profile: 'fluent', clockOffsetMs: 93_412 },
  { profile: 'struggling' },
  { profile: 'steady', offlineAt: 3 },
  { profile: 'fluent' },
  { profile: 'steady' },
  { profile: 'struggling' },
  { profile: 'steady' },
  { profile: 'fluent', reloadAt: 4 },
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

export interface DemoParticipant {
  participant: ParticipantDoc;
  consent: ConsentDoc;
  session: SessionDoc;
  events: EventDoc[];
  persona: Persona;
  sim: SimResult;
}

export interface Demo {
  taskSet: TaskSetDoc;
  study: StudyDoc;
  condition: ConditionDoc;
  /** The blocks the participants were assigned from, so people who try the demo go on after them. */
  allocations: AllocationDoc[];
  participants: DemoParticipant[];
}

/** Builds the whole demo. `now` places the sessions on the six days before it. */
export function buildDemo(options: {
  researcherId: string;
  tasks: Map<string, TaskSource>;
  run: RunPython;
  now: Date;
}): Demo {
  const random = new Random(SEED);
  const tasks = DEMO_TASKS.map((id) => {
    const task = options.tasks.get(id);
    if (!task) throw new Error(`Task ${id} is missing.`);
    return task;
  });
  const day = 24 * 60 * 60_000;
  const firstDay = Math.floor(options.now.getTime() / day) * day - 6 * day;
  const createdAt = new Date(firstDay - day + 10 * 60 * 60_000);

  const taskSet: TaskSetDoc = {
    _id: newId(createdAt.getTime()),
    title: 'Demo: all seven tasks',
    description: 'The bundled tasks in order of difficulty, for the demo study.',
    taskIds: DEMO_TASKS,
    createdBy: null,
    createdAt,
    updatedAt: createdAt,
    archivedAt: null,
  };
  const studyId = newId(createdAt.getTime());
  const study: StudyDoc = {
    _id: studyId,
    title: 'Demo: introductory Python',
    description:
      'Made-up sessions from the seed script, for trying the researcher pages. Join with the code to try the student side.',
    mode: 'course',
    status: 'active',
    joinCode: DEMO_JOIN_CODE,
    signals: { mouse: false, face: false },
    consentVersions: [
      { version: 1, text: CONSENT_TEXT, sha256: sha256(CONSENT_TEXT), publishedAt: createdAt },
    ],
    checkins: { ...DEFAULT_CHECKIN_CONFIG, sliders: true },
    schedule: [
      {
        title: 'Session 1',
        taskSetId: taskSet._id,
        opensAt: null,
        minGapHours: null,
        tasks: tasks.map((t) => ({ id: t.id, version: t.version })),
      },
    ],
    assignment: DEFAULT_ASSIGNMENT,
    retentionDays: null,
    openedAt: createdAt,
    closedAt: null,
    dataDeletedAt: null,
    createdBy: options.researcherId,
    createdAt,
    updatedAt: createdAt,
    synthetic: true,
  };
  const condition: ConditionDoc = {
    _id: newId(createdAt.getTime()),
    studyId,
    name: 'No support',
    support: { ...DEFAULT_SUPPORT, type: 'none' },
    groupSize: 1,
    createdAt,
    synthetic: true,
  };
  // With one condition every block is that condition, filled in the order people joined.
  const blockSize = blockSizeOf(study.assignment, 1);
  const allocations: AllocationDoc[] = Array.from(
    { length: Math.ceil(PERSONAS.length / blockSize) },
    (_, i): AllocationDoc => {
      const order = Array.from({ length: blockSize }, () => condition._id);
      const next = Math.min(blockSize, PERSONAS.length - i * blockSize);
      return {
        _id: `${studyId}:real:${String(i + 1)}`,
        studyId,
        pool: 'real',
        block: i + 1,
        order,
        next,
      };
    },
  );

  const participants = PERSONAS.map((persona, index): DemoParticipant => {
    // Two sessions a day, in the morning and the afternoon (UTC).
    const startMs =
      firstDay +
      Math.floor(index / 2) * day +
      (index % 2 ? 12 : 8) * 60 * 60_000 +
      random.int(0, 150) * 60_000 +
      random.int(0, 59_999);
    const joinedAt = new Date(startMs - random.between(60_000, 200_000));
    const participantId = newId(joinedAt.getTime());
    const sessionId = newId(startMs);
    const sim = simulate({
      persona,
      tasks,
      checkins: study.checkins,
      random,
      run: options.run,
      startMs,
    });
    const events = stamp(sim, { studyId, sessionId, participantId }, startMs);
    const lastSeen = Math.max(...events.map((e) => e.serverTs.getTime()));
    const ended = sim.ending === 'timeout' ? lastSeen : lastSeen + random.between(150, 600);
    const [width, height] = random.pick(VIEWPORTS);

    return {
      persona,
      sim,
      events,
      participant: {
        _id: participantId,
        studyId,
        code: `P${String(index + 1).padStart(3, '0')}`,
        conditionId: condition._id,
        assignment: { method: 'block', block: Math.floor(index / blockSize) + 1, at: joinedAt },
        tokenHashes: [hashToken(newToken())], // nobody holds the token
        personalCodeHash: null,
        isTest: false,
        createdAt: joinedAt,
        joinedAt,
        withdrawnAt: null,
        dataDeletedAt: null,
        synthetic: true,
      },
      consent: {
        _id: newId(joinedAt.getTime()),
        studyId,
        participantId,
        version: 1,
        sha256: sha256(CONSENT_TEXT),
        choices: {},
        givenAt: joinedAt,
        withdrawnAt: null,
      },
      session: {
        _id: sessionId,
        studyId,
        participantId,
        conditionId: condition._id,
        groupId: null,
        index: 1,
        attempt: 1,
        status: 'ended',
        startedAt: new Date(startMs),
        endedAt: new Date(ended),
        endReason: sim.ending,
        lastSeenAt: new Date(sim.ending === 'timeout' ? lastSeen : ended),
        tasks: tasks.map((t) => ({ id: t.id, version: t.version })),
        rejectedEvents: 0,
        client: {
          ...random.pick(CLIENTS),
          viewportWidth: width,
          viewportHeight: height,
          language: random.weighted({ 'fi-FI': 5, 'en-US': 2, 'en-GB': 1, 'sv-FI': 1 }),
        },
        synthetic: true,
      },
    };
  });

  return { taskSet, study, condition, allocations, participants };
}

/**
 * Turns simulated events into stored ones: the envelope as the browser fills it (device clock,
 * the latest clock offset estimate) and the time the server received them (the uploader sends
 * every 2 s, and holds events while offline). Every event is checked against the schema.
 */
export function stamp(
  sim: SimResult,
  ids: { studyId: string; sessionId: string; participantId: string },
  startMs: number,
): EventDoc[] {
  let estimate: number | undefined;
  let load = 0;
  return sim.events.map((timed) => {
    while (load < sim.loads.length && timed.at >= (sim.loads[load] ?? Infinity)) {
      estimate = undefined; // a new page has no estimate until its first sync
      load += 1;
    }
    if (timed.type === 'clock.sync') estimate = timed.payload.estimateMs;
    const deviceMs = startMs + timed.at - sim.clockOffsetMs;
    const event = ClientEvent.parse({
      eventId: newId(Math.floor(deviceMs)),
      schemaVersion: SCHEMA_VERSION,
      ...ids,
      clientTs: new Date(deviceMs).toISOString(),
      clientMono: timed.at,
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
 * synthetic study (such as sessions of people who tried the demo with its join code), and the
 * task sets only synthetic studies use. Real studies and researcher accounts are not touched.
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
  const sessions = await c.sessions.deleteMany(scope);
  await c.consents.deleteMany({
    $or: [{ participantId: { $in: participantIds } }, { studyId: { $in: studyIds } }],
  });
  const participants = await c.participants.deleteMany(scope);
  await c.conditions.deleteMany(scope);
  await c.questionnaires.deleteMany(scope);
  await c.allocations.deleteMany({ studyId: { $in: studyIds } });
  await c.counters.deleteMany({
    _id: { $in: studyIds.flatMap((id) => [`participants:${id}`, `participants:${id}:test`]) },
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

/** Inserts the demo. The participant counter is set so people who try it get P013 onwards. */
export async function insertDemo(c: Collections, demo: Demo): Promise<void> {
  await c.taskSets.insertOne(demo.taskSet);
  await c.studies.insertOne(demo.study);
  await c.conditions.insertOne(demo.condition);
  await c.allocations.insertMany(demo.allocations);
  await c.counters.insertOne({
    _id: `participants:${demo.study._id}`,
    seq: demo.participants.length,
  });
  await c.participants.insertMany(demo.participants.map((p) => p.participant));
  await c.consents.insertMany(demo.participants.map((p) => p.consent));
  await c.sessions.insertMany(demo.participants.map((p) => p.session));
  await c.events.insertMany(demo.participants.flatMap((p) => p.events));
}
