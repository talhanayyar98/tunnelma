/**
 * The pair-programming demo: a study whose students work in pairs (join code TEAM22, course mode,
 * one session of three tasks, groups formed in the waiting room), and 19 synthetic participants:
 * nine pairs and one participant who worked alone after waiting. In one pair a member leaves
 * halfway through.
 *
 * A pair is simulated much as its room runs it: the members' changes go through the server's
 * edit recorder, the scripts come from the real script rules, and roles swap after the
 * condition's minutes. The browsers' side (task opens, runs, prompts shown and closed, clock
 * syncs) follows the web app. Members take turns at the keyboard and chat with canned lines.
 * Check-ins are off in this study, and the demo has no support triggers.
 */
import type {
  CollaborationConfig,
  EventType,
  MemberLabel,
  PayloadOf,
  ScriptKind,
  SessionClient,
} from '@tunnelma/shared';
import {
  DEFAULT_ASSIGNMENT,
  DEFAULT_CHECKIN_CONFIG,
  DEFAULT_COLLABORATION,
  DEFAULT_SUPPORT,
  MEMBER_LABELS,
  RUN_OUTPUT_LIMIT,
  newId,
  scriptPromptText,
  scriptReason,
  slugFrom,
  testsOf,
} from '@tunnelma/shared';
import type { TaskSource } from '@tunnelma/tasks';

import type {
  AllocationDoc,
  Collections,
  ConditionDoc,
  ConsentDoc,
  EventDoc,
  GroupDoc,
  ParticipantDoc,
  SessionDoc,
  StudyDoc,
  TaskSetDoc,
} from '../../src/db';
import type { MemberSession } from '../../src/live/events';
import { memberEvent } from '../../src/live/events';
import type { RecordedEdit } from '../../src/live/recorder';
import { EditRecorder } from '../../src/live/recorder';
import { blockOrder, blockSizeOf } from '../../src/services/assignment';
import { openSnapshots } from '../../src/services/groups';
import type { ScriptDecision, Typed } from '../../src/services/scripts/rules';
import {
  emptyMemory,
  explainBeforeRun,
  nextDriver,
  remember,
  roleSwapDue,
  turnTaking,
} from '../../src/services/scripts/rules';
import { studySlug, taskSetSlug } from '../../src/services/slugs';
import { sha256 } from '../../src/services/studies';
import { hashToken, newToken } from '../../src/services/tokens';
import type { SlipKind } from './code';
import { applyChange, keystrokes, personalStyle, slip } from './code';
import { stamp } from './demo';
import { Random } from './random';
import type { Profile, RunPython, Timed } from './simulate';
import { estimateOffset, simulate } from './simulate';

export const PAIRS_JOIN_CODE = 'TEAM22';
export const PAIRS_SLUG = 'demo-pair-programming';
const SEED = 20_261_213;
export const PAIR_TASKS = ['py-variables', 'py-conditionals', 'py-loops'];
const PARTICIPANTS = 19;
const WAIT_MINUTES = 5;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** As the room: its timer, and a snapshot of changed code every 30 s. */
const TICK_MS = 250;
const SNAPSHOT_EVERY_MS = 30 * SECOND;
/** As the browser: a clock sync every minute. */
const SYNC_EVERY_MS = MINUTE;
/** A pair stops after this long, solved or not. */
const MAX_MS = 45 * MINUTE;

const PAIRS_LOG_ONLY: CollaborationConfig = {
  ...DEFAULT_COLLABORATION,
  chat: true,
  explainBeforeRun: { ...DEFAULT_COLLABORATION.explainBeforeRun, show: false },
  turnTaking: { ...DEFAULT_COLLABORATION.turnTaking, show: false },
};
const PAIRS_WITH_SCRIPTS: CollaborationConfig = {
  chat: true,
  roleSwap: { on: true, everyMin: 5 },
  explainBeforeRun: { ...DEFAULT_COLLABORATION.explainBeforeRun, show: true },
  turnTaking: { ...DEFAULT_COLLABORATION.turnTaking, show: true },
};

const CONSENT_TEXT = `## Demo study: pair programming

This is a demo of Tunnelma's group work. The pairs in it were made up by the seed script; none
of them comes from a real person.

You can join it with the code ${PAIRS_JOIN_CODE} in two browsers to try working in a pair. What
you do here is recorded like in a real study, but it is **not research data** and is deleted
whenever the demo data is made again (\`pnpm seed --reset\`).

You join with the code only: no name or email. Please do not type anything personal into the
editor or the chat.`;

const CHAT = {
  start: [
    'Shall I type first?',
    'I can start typing.',
    'Let’s read the task first.',
    'You type, I’ll watch for typos.',
    'This one looks short.',
  ],
  beforeRun: [
    'Looks right to me.',
    'Run it?',
    'Wait, check the indentation.',
    'I think this works now.',
  ],
  explain: [
    'It should print the total.',
    'I think the tests check the return value.',
    'My guess: it passes.',
    'It might fail on the empty case.',
    'The first test should pass at least.',
  ],
  failed: [
    'Look at the last line of the error.',
    'Maybe the range is off by one?',
    'The test wants a different value.',
    'Is that the right variable name?',
    'Let me try this time.',
  ],
  solved: ['Nice!', 'It passes!', 'Great, next one.', 'That was quick.'],
  turn: ['Your turn to type.', 'OK, I’ll take over.'],
  roles: ['Your keyboard now.', 'OK, I drive.'],
};

const HABITS: Record<
  Profile,
  {
    cps: [number, number];
    typo: number;
    readSec: [number, number];
    thinkSec: [number, number];
    slip: number;
    patience: number;
  }
> = {
  fluent: {
    cps: [4.5, 6.5],
    typo: 0.02,
    readSec: [15, 35],
    thinkSec: [4, 15],
    slip: 0.3,
    patience: 10,
  },
  steady: {
    cps: [2.8, 4.2],
    typo: 0.04,
    readSec: [25, 55],
    thinkSec: [8, 30],
    slip: 0.45,
    patience: 8,
  },
  struggling: {
    cps: [1.6, 2.8],
    typo: 0.07,
    readSec: [35, 90],
    thinkSec: [20, 80],
    slip: 0.65,
    patience: 6,
  },
};
const DIFFICULTY = { easy: 0.8, medium: 1.15, hard: 1.4 } as const;
const SLIPS: Record<SlipKind, number> = { syntax: 2, name: 2, logic: 4, type: 1 };

const CLIENTS: Omit<SessionClient, 'viewportWidth' | 'viewportHeight' | 'language'>[] = [
  { browser: 'Chrome 142', os: 'Windows', timezoneOffsetMin: -120 },
  { browser: 'Chrome 141', os: 'macOS', timezoneOffsetMin: -120 },
  { browser: 'Firefox 145', os: 'Linux', timezoneOffsetMin: -120 },
  { browser: 'Edge 142', os: 'Windows', timezoneOffsetMin: -120 },
];

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

export interface PairsDemo {
  taskSet: TaskSetDoc;
  study: StudyDoc;
  conditions: ConditionDoc[];
  allocations: AllocationDoc[];
  participants: { participant: ParticipantDoc; consent: ConsentDoc }[];
  sessions: SessionDoc[];
  groups: GroupDoc[];
  events: EventDoc[];
  /** One line per group and for the participant who worked alone, for the seed's output. */
  summary: string[];
}

interface Arrival {
  index: number;
  participantId: string;
  code: string;
  conditionId: string;
  startMs: number;
  profile: Profile;
  client: SessionClient;
}

/** Builds the pair demo. `now` places the class two days before it. */
export function buildPairsDemo(options: {
  researcherId: string;
  tasks: Map<string, TaskSource>;
  run: RunPython;
  now: Date;
}): PairsDemo {
  const random = new Random(SEED);
  const tasks = PAIR_TASKS.map((id) => {
    const task = options.tasks.get(id);
    if (!task) throw new Error(`Task ${id} is missing.`);
    return task;
  });
  const classStart = Math.floor(options.now.getTime() / DAY) * DAY - 2 * DAY + 9 * HOUR;
  const createdAt = new Date(classStart - 3 * DAY);
  const synthetic = true;

  const taskSet: TaskSetDoc = {
    _id: newId(createdAt.getTime()),
    slug: slugFrom('Demo pairs basics', 'task-set'),
    title: 'Demo pairs: basics',
    description: 'The tasks of the pair-programming demo.',
    taskIds: PAIR_TASKS,
    createdBy: null,
    createdAt,
    updatedAt: createdAt,
    archivedAt: null,
  };
  const studyId = newId(createdAt.getTime());
  const study: StudyDoc = {
    _id: studyId,
    slug: PAIRS_SLUG,
    title: 'Demo: pair programming',
    description:
      'Made-up pairs from the seed script, for trying the group pages. Join with the code in two browsers to try working in a pair.',
    mode: 'course',
    language: 'en',
    status: 'active',
    joinCode: PAIRS_JOIN_CODE,
    signals: { mouse: false, face: false, faceBlendshapes: false },
    consentVersions: [
      { version: 1, text: CONSENT_TEXT, sha256: sha256(CONSENT_TEXT), publishedAt: createdAt },
    ],
    checkins: { ...DEFAULT_CHECKIN_CONFIG, enabled: false },
    schedule: [
      {
        title: 'Pair session',
        taskSetId: taskSet._id,
        opensAt: null,
        minGapHours: null,
        tasks: tasks.map((t) => ({ id: t.id, version: t.version })),
      },
    ],
    assignment: DEFAULT_ASSIGNMENT,
    grouping: { method: 'random', waitMinutes: WAIT_MINUTES },
    llm: null,
    estimation: null,
    retentionDays: null,
    openedAt: createdAt,
    closedAt: null,
    dataDeletedAt: null,
    createdBy: options.researcherId,
    createdAt,
    updatedAt: createdAt,
    synthetic,
  };
  const condition = (name: string, collaboration: CollaborationConfig): ConditionDoc => ({
    _id: newId(createdAt.getTime()),
    studyId,
    name,
    support: { ...DEFAULT_SUPPORT, type: 'none' },
    groupSize: 2,
    collaboration,
    createdAt,
    synthetic,
  });
  const conditions = [
    condition('Pairs', PAIRS_LOG_ONLY),
    condition('Pairs with scripts', PAIRS_WITH_SCRIPTS),
  ];

  const blockSize = blockSizeOf(study.assignment, conditions.length);
  const allocations = Array.from(
    { length: Math.ceil(PARTICIPANTS / blockSize) },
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
      next: Math.min(blockSize, PARTICIPANTS - i * blockSize),
    }),
  );

  // A class: everyone arrives within twelve minutes.
  const starts = Array.from(
    { length: PARTICIPANTS },
    () => classStart + random.between(0, 12 * MINUTE),
  ).sort((a, b) => a - b);
  const arrivals = starts.map((startMs, index): Arrival => {
    const block = Math.floor(index / blockSize);
    return {
      index,
      participantId: newId(Math.floor(startMs) - 90 * SECOND),
      code: `P${String(index + 1).padStart(3, '0')}`,
      conditionId: allocations[block]?.order[index % blockSize] ?? '',
      startMs: Math.floor(startMs),
      profile: random.weighted({ fluent: 3, steady: 5, struggling: 2 }),
      client: {
        ...random.pick(CLIENTS),
        viewportWidth: random.pick([1920, 1536, 1440]),
        viewportHeight: random.pick([947, 730, 789]),
        language: random.weighted({ 'fi-FI': 5, 'en-US': 2, 'en-GB': 1 }),
      },
    };
  });

  const participants = arrivals.map((a) => {
    const joinedAt = new Date(a.startMs - random.between(30 * SECOND, 90 * SECOND));
    return {
      participant: {
        _id: a.participantId,
        studyId,
        code: a.code,
        conditionId: a.conditionId,
        assignment: {
          method: 'block' as const,
          block: Math.floor(a.index / blockSize) + 1,
          at: joinedAt,
        },
        tokenHashes: [hashToken(newToken())], // nobody holds the token
        personalCodeHash: null,
        isTest: false,
        team: null,
        createdAt: joinedAt,
        joinedAt,
        withdrawnAt: null,
        dataDeletedAt: null,
        synthetic,
      },
      consent: {
        _id: newId(joinedAt.getTime()),
        studyId,
        participantId: a.participantId,
        version: 1,
        sha256: sha256(CONSENT_TEXT),
        choices: {},
        givenAt: joinedAt,
        withdrawnAt: null,
      },
    };
  });

  // The waiting room: within a condition, the next two to arrive form a pair.
  const waiting = new Map<string, Arrival>();
  const pairs: { members: [Arrival, Arrival]; formedAt: number }[] = [];
  for (const a of arrivals) {
    const first = waiting.get(a.conditionId);
    if (first) {
      waiting.delete(a.conditionId);
      pairs.push({
        members: [first, a],
        formedAt: a.startMs + Math.round(random.between(800, 2500)),
      });
    } else {
      waiting.set(a.conditionId, a);
    }
  }
  const alone = [...waiting.values()];

  const sessionTasks = tasks.map((t) => ({ id: t.id, version: t.version }));
  const sessions: SessionDoc[] = [];
  const groups: GroupDoc[] = [];
  const events: EventDoc[] = [];
  const summary: string[] = [];
  const conditionOf = new Map(conditions.map((c) => [c._id, c]));
  // In the second pair with scripts, a member leaves halfway.
  const leaving = pairs.filter((p) => p.members[0].conditionId === conditions[1]?._id)[1];

  for (const [i, pair] of pairs.entries()) {
    const condition = conditionOf.get(pair.members[0].conditionId);
    if (!condition) throw new Error('A pair has no condition.');
    const code = `G${String(i + 1).padStart(3, '0')}`;
    const sim = new PairSim({
      studyId,
      code,
      arrivals: pair.members,
      formedAt: pair.formedAt,
      tasks,
      config: condition.collaboration,
      random,
      run: options.run,
      leaves: pair === leaving,
    });
    const result = sim.play();
    groups.push(result.group);
    events.push(...result.events);
    for (const [k, a] of pair.members.entries()) {
      const m = result.members[k];
      if (!m) continue;
      sessions.push({
        _id: m.sessionId,
        studyId,
        participantId: a.participantId,
        conditionId: a.conditionId,
        groupId: result.group._id,
        groupState: 'grouped',
        index: 1,
        attempt: 1,
        status: 'ended',
        startedAt: new Date(a.startMs),
        endedAt: new Date(m.endedAt),
        endReason: m.endReason,
        lastSeenAt: new Date(m.endedAt),
        tasks: sessionTasks,
        rejectedEvents: 0,
        client: a.client,
        synthetic,
      });
    }
    summary.push(
      `${code}  ${condition.name.padEnd(18)} ${pair.members.map((a) => a.code).join(' + ')}  ${String(result.group.solved.length)}/${String(tasks.length)} solved  ${result.scripts}${pair === leaving ? '  one member left' : ''}`,
    );
  }

  for (const a of alone) {
    const { session, events: own } = aloneSession(a, studyId, tasks, study, random, options.run);
    sessions.push(session);
    events.push(...own);
    summary.push(
      `${a.code}  ${(conditionOf.get(a.conditionId)?.name ?? '').padEnd(18)} worked alone after waiting ${String(WAIT_MINUTES)} min`,
    );
  }

  return {
    taskSet,
    study,
    conditions,
    allocations,
    participants,
    sessions,
    groups,
    events,
    summary,
  };
}

/** A participant nobody joined: they wait out the limit, then work on their own. */
function aloneSession(
  a: Arrival,
  studyId: string,
  tasks: TaskSource[],
  study: StudyDoc,
  random: Random,
  run: RunPython,
): { session: SessionDoc; events: EventDoc[] } {
  const sessionId = newId(a.startMs);
  const waitMs = WAIT_MINUTES * MINUTE + Math.round(random.between(1_000, 4_000));
  const sim = simulate({
    persona: { profile: a.profile },
    tasks,
    checkins: study.checkins,
    random,
    run,
    startMs: a.startMs + waitMs,
    sessionIndex: 1,
  });
  const shift = (at: number): number => at + waitMs;
  const waitingRoom: Timed[] = [
    { at: 0, type: 'page.state', payload: { state: 'visible' } },
    { at: 2, type: 'session.start', payload: { sessionIndex: 1, taskIds: PAIR_TASKS } },
    ...syncsBetween(5_000, waitMs, sim.clockOffsetMs, sim.rttMs, random),
  ];
  // The simulated session starts with the page load and session.start, which happened earlier.
  const work = sim.events.slice(2).map((e) => ({
    ...e,
    at: shift(e.at),
    ...(e.serverAt !== undefined && { serverAt: shift(e.serverAt) }),
  })) as Timed[];
  const stamped = stamp(
    {
      events: [...waitingRoom, ...work],
      loads: sim.loads.map((at) => (at === 0 ? 0 : shift(at))),
      offline: sim.offline.map((gap) => ({ from: shift(gap.from), to: shift(gap.to) })),
      clockOffsetMs: sim.clockOffsetMs,
      rttMs: sim.rttMs,
    },
    { studyId, sessionId, participantId: a.participantId },
    a.startMs,
  );
  const lastSeen = Math.max(...stamped.map((e) => e.serverTs.getTime()));
  const ended = sim.ending === 'timeout' ? lastSeen : lastSeen + 300;
  return {
    events: stamped,
    session: {
      _id: sessionId,
      studyId,
      participantId: a.participantId,
      conditionId: a.conditionId,
      groupId: null,
      groupState: 'alone',
      index: 1,
      attempt: 1,
      status: 'ended',
      startedAt: new Date(a.startMs),
      endedAt: new Date(ended),
      endReason: sim.ending,
      lastSeenAt: new Date(ended),
      tasks: tasks.map((t) => ({ id: t.id, version: t.version })),
      rejectedEvents: 0,
      client: a.client,
      synthetic: true,
    },
  };
}

/** Clock syncs every minute from `from` to `to` (session time), as the browser makes them. */
function syncsBetween(
  from: number,
  to: number,
  clockOffsetMs: number,
  rttMs: number,
  random: Random,
): Timed[] {
  const out: Timed[] = [];
  for (let at = from; at < to; at += SYNC_EVERY_MS)
    out.push(syncAt(at, clockOffsetMs, rttMs, random));
  return out;
}

function syncAt(at: number, clockOffsetMs: number, rttMs: number, random: Random): Timed {
  let t = at + random.between(5, 40);
  const readings = Array.from({ length: 5 }, () => {
    const rtt = round3(Math.max(4, rttMs * Math.exp(random.normal(0, 0.3))));
    t += rtt;
    return { offsetMs: round3(clockOffsetMs + random.normal(0, rtt * 0.2)), rttMs: rtt };
  });
  return {
    at: round3(t),
    type: 'clock.sync',
    payload: { readings, estimateMs: estimateOffset(readings) },
  };
}

interface Prompt {
  triggerId: string;
  script: ScriptKind;
  shownAt: number;
  /** When the member presses OK; the run's own member closes explain prompts with "Run now". */
  closeAt: number;
}

interface Member {
  arrival: Arrival;
  participantId: string;
  sessionId: string;
  label: MemberLabel;
  session: MemberSession;
  cps: number;
  clockOffsetMs: number;
  rttMs: number;
  /** Browser events; `at` is session time. */
  browser: Timed[];
  server: EventDoc[];
  prompts: Prompt[];
  nextSyncAt: number;
  finished: boolean;
  endedAt: number;
  endReason: 'finished' | 'left';
}

interface PairInput {
  studyId: string;
  code: string;
  arrivals: [Arrival, Arrival];
  formedAt: number;
  tasks: TaskSource[];
  config: CollaborationConfig;
  random: Random;
  run: RunPython;
  /** The second member leaves after the first run on the second task. */
  leaves: boolean;
}

/** One pair's session, from the group forming to the last member finishing. */
class PairSim {
  readonly #in: PairInput;
  readonly #random: Random;
  readonly #config: CollaborationConfig;
  readonly #groupId: string;
  readonly #members: Member[];
  readonly #recorder: EditRecorder;
  readonly #code = new Map<string, string>();
  readonly #snapshotVersion = new Map<string, number>();
  readonly #style: (code: string) => string;
  readonly #solved: string[] = [];
  readonly #triggers = new Map<ScriptKind, number>();

  #now: number;
  #lastTick: number;
  #lastSnapshot: number;
  #memory = emptyMemory();
  #typed: Typed[] = [];
  #connectedMs = 0;
  #driverId: string | null;
  #position = 0;
  #typist: Member;
  /** Set when the keyboard should change hands: a role swap, or a turn-taking prompt heeded. */
  #handover = false;

  constructor(input: PairInput) {
    this.#in = input;
    this.#random = input.random;
    this.#config = input.config;
    this.#groupId = newId(input.formedAt);
    this.#now = input.formedAt;
    this.#lastTick = input.formedAt;
    this.#lastSnapshot = input.formedAt;
    this.#style = personalStyle(this.#random);
    this.#members = input.arrivals.map((a, i): Member => {
      const sessionId = newId(a.startMs);
      return {
        arrival: a,
        participantId: a.participantId,
        sessionId,
        label: MEMBER_LABELS[i] ?? 'Violet',
        session: {
          participantId: a.participantId,
          sessionId,
          studyId: input.studyId,
          startedAt: new Date(a.startMs),
          synthetic: true,
        },
        cps: this.#random.between(...HABITS[a.profile].cps),
        clockOffsetMs: round3(this.#random.normal(0, 250)),
        rttMs: this.#random.between(20, 90),
        browser: [],
        server: [],
        prompts: [],
        nextSyncAt: a.startMs + 5_000,
        finished: false,
        endedAt: 0,
        endReason: 'finished',
      };
    });
    const [first] = this.#members;
    if (!first) throw new Error('A pair needs members.');
    this.#typist = first;
    this.#driverId = this.#config.roleSwap.on ? first.participantId : null;
    for (const task of input.tasks) this.#code.set(task.id, task.starterCode);
    this.#recorder = new EditRecorder(new Map(), (edit) => {
      this.#recorded(edit);
    });
  }

  play(): {
    group: GroupDoc;
    events: EventDoc[];
    members: { sessionId: string; endedAt: number; endReason: 'finished' | 'left' }[];
    scripts: string;
  } {
    const { tasks, formedAt } = this.#in;
    // Before the group: the page, the session and clock syncs in the waiting room.
    for (const m of this.#members) {
      const start = m.arrival.startMs;
      this.#browser(m, 'page.state', { state: 'visible' }, start);
      this.#browser(m, 'session.start', { sessionIndex: 1, taskIds: PAIR_TASKS }, start + 2);
      while (m.nextSyncAt < formedAt) this.#sync(m);
    }
    this.#form();

    for (const [index, task] of tasks.entries()) {
      if (this.#task(task, index) === 'stop') break;
      if (index + 1 < tasks.length) {
        this.#advance(this.#random.between(2_000, 6_000));
        this.#goto(index + 1, this.#random.pick(this.#active()));
      }
    }

    const allSolved = this.#solved.length === tasks.length;
    const finishing = this.#random.chance(0.5) ? this.#active().reverse() : this.#active();
    for (const m of finishing) {
      this.#advance(this.#random.between(2_000, 9_000));
      this.#end(m, allSolved ? 'finished' : 'left');
    }

    const endedAt = Math.max(...this.#members.map((m) => m.endedAt));
    const group: GroupDoc = {
      _id: this.#groupId,
      studyId: this.#in.studyId,
      conditionId: this.#members[0]?.arrival.conditionId ?? '',
      code: this.#in.code,
      sessionIndex: 1,
      formation: 'random',
      team: null,
      members: this.#members.map((m) => ({
        participantId: m.participantId,
        sessionId: m.sessionId,
        label: m.label,
        joinedAt: new Date(formedAt),
      })),
      position: this.#position,
      solved: this.#solved,
      driverId: this.#driverId,
      formedAt: new Date(formedAt),
      endedAt: new Date(endedAt),
      synthetic: true,
    };
    const events = this.#members.flatMap((m) => [
      ...stamp(
        {
          events: [...m.browser].sort((a, b) => a.at - b.at),
          loads: [0],
          offline: [],
          clockOffsetMs: m.clockOffsetMs,
          rttMs: round3(m.rttMs),
        },
        { studyId: this.#in.studyId, sessionId: m.sessionId, participantId: m.participantId },
        m.arrival.startMs,
        { id: this.#groupId, from: formedAt - m.arrival.startMs },
      ),
      ...m.server,
    ]);
    const scripts = [...this.#triggers]
      .map(([script, n]) => `${String(n)} ${script.replaceAll('_', ' ')}`)
      .join(', ');
    return {
      group,
      events,
      members: this.#members.map((m) => ({
        sessionId: m.sessionId,
        endedAt: m.endedAt,
        endReason: m.endReason,
      })),
      scripts: scripts || 'no script triggers',
    };
  }

  // ----- The group forms, as formGroup and the room do it -----

  #form(): void {
    const { formedAt, tasks } = this.#in;
    const first = tasks[0];
    if (!first) return;
    for (const m of this.#members) {
      this.#server(m, 'group.formed', {
        groupCode: this.#in.code,
        formation: 'random',
        members: this.#members.map((x) => ({ participantId: x.participantId, label: x.label })),
        waitedMs: Math.max(0, formedAt - m.arrival.startMs),
      });
    }
    const opens = openSnapshots(
      this.#members.map((m) => m.session),
      this.#groupId,
      first.id,
      first.starterCode,
      0,
      new Date(formedAt),
    );
    for (const [i, event] of opens.entries()) this.#members[i]?.server.push(event);

    // Each browser joins the room, and opens the first task.
    this.#advance(this.#random.between(100, 500));
    for (const m of this.#members) this.#server(m, 'group.presence', { state: 'online' });
    if (this.#config.roleSwap.on && this.#driverId !== null) {
      this.#trigger(
        {
          script: 'role_swap',
          outcome: 'delivered',
          reason: scriptReason('role_swap', this.#config, { first: true }),
        },
        { driverId: this.#driverId, first: true },
      );
    }
    for (const m of this.#members) {
      this.#browser(
        m,
        'task.open',
        {
          taskId: first.id,
          taskVersion: first.version,
          position: 1,
          total: tasks.length,
        },
        this.#now + this.#random.between(300, 1_500),
      );
    }
  }

  // ----- A task -----

  #task(task: TaskSource, index: number): 'solved' | 'skipped' | 'stop' {
    const readers = this.#active();
    const readSec = Math.max(
      ...readers.map((m) => this.#random.between(...HABITS[m.arrival.profile].readSec)),
    );
    this.#advance(readSec * SECOND);
    if (this.#random.chance(0.5)) this.#chat(this.#random.pick(readers), CHAT.start);
    this.#typist = this.#chooseTypist(index);

    const patience = Math.min(...readers.map((m) => HABITS[m.arrival.profile].patience));
    for (let attempt = 0; ; attempt += 1) {
      if (this.#now - this.#in.formedAt > MAX_MS) return 'stop';
      this.#typeTo(task, this.#attempt(task, attempt));
      if (this.#random.chance(0.3) && this.#active().length > 1) {
        this.#chat(this.#navigator(), CHAT.beforeRun);
      }
      const passed = this.#run(task, this.#typist);
      if (this.#in.leaves && index === 1 && attempt === 0) this.#leave();
      if (passed) {
        if (this.#random.chance(0.6)) this.#chat(this.#random.pick(this.#active()), CHAT.solved);
        return 'solved';
      }
      this.#advance(this.#random.between(2_500, 8_000)); // reading the output
      if (this.#active().length > 1 && this.#random.chance(0.55)) {
        this.#chat(this.#navigator(), CHAT.failed);
      }
      if (attempt + 1 >= patience) return 'skipped';
      const think = HABITS[this.#typist.arrival.profile].thinkSec;
      this.#advance(this.#random.between(...think) * SECOND);
      // Without roles, the other member often takes over after a failed run.
      if (!this.#config.roleSwap.on && this.#random.chance(0.35)) this.#typist = this.#navigator();
    }
  }

  /** Who types first on a task: the driver, or whoever takes the keyboard. */
  #chooseTypist(index: number): Member {
    const active = this.#active();
    if (this.#driverId !== null) {
      return active.find((m) => m.participantId === this.#driverId) ?? this.#typist;
    }
    if (active.length === 1) return active[0] ?? this.#typist;
    if (index === 0)
      return this.#random.chance(0.6) ? (active[0] ?? this.#typist) : this.#navigator();
    return this.#random.chance(0.5) ? this.#typist : this.#navigator();
  }

  /** The member not typing, or the typist when alone. */
  #navigator(): Member {
    return this.#active().find((m) => m !== this.#typist) ?? this.#typist;
  }

  /** The code the pair means to run on this attempt. */
  #attempt(task: TaskSource, attempt: number): string {
    const solution = this.#style(task.solution);
    const habits = HABITS[this.#typist.arrival.profile];
    const chance = habits.slip * DIFFICULTY[task.difficulty] * 0.5 ** attempt;
    if (!this.#random.chance(Math.min(0.9, chance))) return solution;
    for (let tries = 0; tries < 4; tries += 1) {
      const wrong = slip(task.solution, this.#random.weighted(SLIPS), this.#random);
      if (wrong !== null) return this.#style(wrong);
    }
    return solution;
  }

  /** Types from the shared code to `target`; the keyboard may change hands on the way. */
  #typeTo(task: TaskSource, target: string): void {
    for (let handovers = 0; handovers < 10; handovers += 1) {
      const code = this.#code.get(task.id) ?? '';
      if (code === target) return;
      const typist = this.#typist;
      const habits = HABITS[typist.arrival.profile];
      const keys = keystrokes(
        code,
        target,
        { cps: typist.cps, typo: habits.typo, hesitation: 1 },
        this.#random,
      );
      let interrupted = false;
      for (const key of keys) {
        this.#advance(key.delayMs);
        if (this.#handover || typist.finished) {
          interrupted = true;
          break;
        }
        this.#edit(typist, task.id, key.change);
      }
      if (!interrupted) return;
      this.#handover = false;
      this.#typist =
        this.#driverId === null
          ? this.#navigator()
          : (this.#active().find((m) => m.participantId === this.#driverId) ?? this.#typist);
      this.#advance(this.#random.between(1_500, 5_000)); // changing seats
    }
  }

  #edit(
    m: Member,
    taskId: string,
    change: { offset: number; deleted: number; inserted: string },
  ): void {
    this.#code.set(taskId, applyChange(this.#code.get(taskId) ?? '', change));
    this.#recorder.record(m.participantId, taskId, [change], this.#now);
  }

  // ----- Runs -----

  /** A member presses Run; returns whether every test passed. */
  #run(task: TaskSource, runner: Member): boolean {
    const runId = newId(this.#now);
    const decision = explainBeforeRun(this.#config, this.#memory, this.#now);
    this.#trigger(decision, { runId, by: runner.participantId });
    if (decision.outcome === 'delivered') {
      if (this.#random.chance(0.7)) this.#chat(this.#random.pick(this.#active()), CHAT.explain);
      this.#advance(this.#random.between(4_000, 20_000));
      // "Run now" closes the runner's prompt.
      const prompt = runner.prompts.find((p) => p.script === 'explain_before_run');
      if (prompt) {
        runner.prompts = runner.prompts.filter((p) => p !== prompt);
        this.#browser(runner, 'script.closed', {
          triggerId: prompt.triggerId,
          reason: 'acknowledged',
          waitedMs: round3(this.#now - prompt.shownAt),
        });
      }
    }
    this.#recorder.flush();
    const docVersion = this.#recorder.version(task.id);
    this.#advance(this.#random.between(60, 250));
    const code = this.#code.get(task.id) ?? '';
    this.#browser(runner, 'code.snapshot', { taskId: task.id, docVersion, reason: 'run', code });

    const result = this.#in.run(code, testsOf(task));
    const durationMs = round3(this.#random.between(5, 35));
    this.#advance(durationMs + this.#random.between(1, 5));
    const cut = (text: string): { text: string; truncated: boolean } => ({
      text: text.slice(0, RUN_OUTPUT_LIMIT),
      truncated: text.length > RUN_OUTPUT_LIMIT,
    });
    const stdout = cut(result.stdout);
    const stderr = cut(result.stderr);
    this.#browser(runner, 'code.run', {
      taskId: task.id,
      runId,
      docVersion,
      status: result.status,
      durationMs,
      stdout: stdout.text,
      stdoutTruncated: stdout.truncated,
      stderr: stderr.text,
      stderrTruncated: stderr.truncated,
    });
    if (result.error) {
      const { line } = result.error;
      this.#browser(runner, 'code.error', {
        taskId: task.id,
        runId,
        errorType: result.error.type.slice(0, 100),
        message: result.error.message.slice(0, 2_000),
        ...(line !== null && line >= 1 && { line }),
      });
    }
    if (result.status === 'ok') {
      this.#browser(runner, 'test.result', {
        taskId: task.id,
        runId,
        passed: result.tests.filter((t) => t.passed).length,
        total: result.tests.length,
        tests: result.tests.map((t) => ({
          name: t.name,
          passed: t.passed,
          ...(t.message !== undefined && { message: t.message.slice(0, 1_000) }),
        })),
      });
    }
    const passed =
      result.status === 'ok' && result.tests.length > 0 && result.tests.every((t) => t.passed);
    if (passed && !this.#solved.includes(task.id)) this.#solved.push(task.id);
    return passed;
  }

  // ----- The room's side -----

  /** Time passes; the room's timer ticks every 250 ms. */
  #advance(ms: number): void {
    const end = this.#now + Math.max(0, ms);
    while (this.#now < end) {
      const tick = this.#lastTick + TICK_MS;
      this.#now = Math.min(end, tick);
      if (this.#now === tick) this.#tick();
    }
  }

  #tick(): void {
    const elapsed = this.#now - this.#lastTick;
    this.#lastTick = this.#now;
    if (this.#config.roleSwap.on && this.#active().length > 0) {
      this.#connectedMs += elapsed;
      if (roleSwapDue(this.#config, this.#connectedMs)) this.#swapRoles(false);
    }
    this.#recorder.tick(this.#now);
    if (this.#now - this.#lastSnapshot >= SNAPSHOT_EVERY_MS) {
      this.#lastSnapshot = this.#now;
      this.#intervalSnapshots();
    }
    for (const m of this.#active()) {
      if (this.#now >= m.nextSyncAt) this.#sync(m);
      this.#settle(m, this.#now);
    }
  }

  #recorded(edit: RecordedEdit): void {
    const m = this.#member(edit.authorId);
    this.#server(m, 'code.edit', {
      taskId: edit.taskId,
      docVersion: edit.docVersion,
      changes: edit.changes,
    });
    if (edit.inserted === 0) return;
    const windowMs = this.#config.turnTaking.windowSec * SECOND;
    this.#typed = [
      ...this.#typed.filter((t) => this.#now - t.at <= windowMs),
      { at: this.#now, participantId: edit.authorId, chars: edit.inserted },
    ];
    const decision = turnTaking(
      this.#config,
      this.#memory,
      this.#typed,
      this.#active().map((x) => x.participantId),
      this.#now,
    );
    if (!decision) return;
    this.#trigger(decision, {});
    // Most pairs heed the prompt and change hands.
    if (decision.outcome === 'delivered' && this.#random.chance(0.75)) {
      this.#chat(this.#typist, CHAT.turn, false);
      this.#handover = true;
    }
  }

  #intervalSnapshots(): void {
    this.#recorder.flush();
    for (const task of this.#in.tasks) {
      const version = this.#recorder.version(task.id);
      if (version === (this.#snapshotVersion.get(task.id) ?? 0)) continue;
      this.#snapshotVersion.set(task.id, version);
      const code = this.#code.get(task.id) ?? '';
      for (const m of this.#active()) {
        this.#server(m, 'code.snapshot', {
          taskId: task.id,
          docVersion: version,
          reason: 'interval',
          code,
        });
      }
    }
  }

  #swapRoles(driverFinished: boolean): void {
    this.#connectedMs = 0;
    const order = this.#active().map((m) => m.participantId);
    if (order.length < (driverFinished ? 1 : 2)) return;
    const driverId = nextDriver(order, this.#driverId);
    if (driverId === null) return;
    this.#driverId = driverId;
    this.#trigger(
      {
        script: 'role_swap',
        outcome: 'delivered',
        reason: scriptReason('role_swap', this.#config, { driverFinished }),
      },
      { driverId },
    );
    if (this.#typist.participantId !== driverId) {
      this.#handover = true;
      if (!driverFinished && this.#random.chance(0.4)) {
        this.#chat(this.#member(driverId), CHAT.roles, false);
      }
    }
  }

  /** As the room: the trigger in every working member's session, and the prompt for each. */
  #trigger(
    decision: ScriptDecision,
    extra: { driverId?: string; runId?: string; by?: string; first?: boolean },
  ): void {
    const taskId = this.#in.tasks[this.#position]?.id ?? PAIR_TASKS[0] ?? '';
    const triggerId = newId(this.#now);
    const payload: PayloadOf<'script.trigger'> = {
      triggerId,
      script: decision.script,
      reason: decision.reason,
      outcome: decision.outcome,
      taskId,
      ...(extra.driverId !== undefined && { driverId: extra.driverId }),
      ...(extra.runId !== undefined && { runId: extra.runId }),
      ...(decision.shares && { shares: decision.shares }),
    };
    for (const m of this.#active()) this.#server(m, 'script.trigger', payload);
    this.#triggers.set(decision.script, (this.#triggers.get(decision.script) ?? 0) + 1);
    this.#memory = remember(this.#memory, decision, this.#now);
    if (decision.outcome !== 'delivered') return;
    const members = this.#active().map((m) => ({ participantId: m.participantId, label: m.label }));
    for (const m of this.#active()) {
      const by = extra.by === undefined ? undefined : this.#member(extra.by);
      const why =
        decision.script === 'explain_before_run' && by
          ? by === m
            ? 'You pressed Run'
            : `${by.label} pressed Run`
          : decision.reason;
      const text = scriptPromptText(decision.script, {
        you: m.participantId,
        members,
        driverId: this.#driverId,
        first: extra.first ?? false,
      });
      this.#show(m, { triggerId, script: decision.script, text, why }, by === m);
    }
  }

  /** The browser shows a prompt; a newer role or turn-taking prompt takes an older one's place. */
  #show(m: Member, shown: PayloadOf<'script.shown'>, runsIt: boolean): void {
    const at = this.#now + this.#random.between(80, 400);
    this.#settle(m, at);
    if (shown.script !== 'explain_before_run') {
      for (const p of m.prompts.filter((x) => x.script === shown.script)) {
        this.#browser(m, 'script.closed', { triggerId: p.triggerId, reason: 'replaced' }, at);
      }
      m.prompts = m.prompts.filter((x) => x.script !== shown.script);
    }
    this.#browser(m, 'script.shown', shown, at);
    m.prompts.push({
      triggerId: shown.triggerId,
      script: shown.script,
      shownAt: at,
      closeAt: runsIt ? Infinity : at + this.#random.between(2_500, 9_000),
    });
  }

  /** Prompts the member closed with OK by `upTo`; with a reason, the rest close for it then. */
  #settle(m: Member, upTo: number, reason?: 'task_changed' | 'session_end'): void {
    const open: Prompt[] = [];
    for (const p of m.prompts) {
      if (p.closeAt <= upTo) {
        this.#browser(
          m,
          'script.closed',
          { triggerId: p.triggerId, reason: 'acknowledged' },
          p.closeAt,
        );
      } else if (reason) {
        this.#browser(m, 'script.closed', { triggerId: p.triggerId, reason }, upTo);
      } else {
        open.push(p);
      }
    }
    m.prompts = open;
  }

  /** A member moves the group to another task; every browser follows and opens it. */
  #goto(position: number, by: Member): void {
    const task = this.#in.tasks[position];
    if (!task) return;
    this.#recorder.flush();
    this.#position = position;
    for (const m of this.#active()) this.#settle(m, this.#now, 'task_changed');
    const opens = openSnapshots(
      this.#active().map((m) => m.session),
      this.#groupId,
      task.id,
      this.#code.get(task.id) ?? '',
      this.#recorder.version(task.id),
      new Date(this.#now),
    );
    for (const [i, event] of opens.entries()) this.#active()[i]?.server.push(event);
    for (const m of this.#active()) {
      this.#browser(
        m,
        'task.open',
        {
          taskId: task.id,
          taskVersion: task.version,
          position: position + 1,
          total: this.#in.tasks.length,
          by: by.participantId,
        },
        this.#now + (m === by ? 30 : this.#random.between(100, 700)),
      );
    }
  }

  /** The second member leaves early: Finish, then their session ends and the room lets go. */
  #leave(): void {
    const m = this.#members[1];
    if (!m || m.finished || this.#active().length < 2) return;
    this.#advance(this.#random.between(5_000, 20_000));
    this.#end(m, 'left');
    this.#typist = this.#active()[0] ?? this.#typist;
    this.#handover = false;
  }

  /** A member's session ends: as the browser and the room's memberEnded do it. */
  #end(m: Member, reason: 'finished' | 'left'): void {
    this.#settle(m, this.#now, 'session_end');
    this.#browser(m, 'session.end', { reason });
    this.#advance(this.#random.between(150, 600));
    this.#recorder.flush();
    m.finished = true;
    m.endedAt = this.#now;
    m.endReason = reason;
    this.#server(m, 'group.presence', { state: 'offline' }, this.#now + 20);
    if (this.#driverId === m.participantId && this.#active().length > 0) this.#swapRoles(true);
  }

  // ----- Events -----

  /**
   * A chat message, stored when the member sends it. `wait`: the member types it now and time
   * passes; otherwise (inside the room's callbacks) it is sent a few seconds later.
   */
  #chat(m: Member, lines: readonly string[], wait = true): void {
    if (!this.#config.chat || m.finished) return;
    const typing = this.#random.between(2_000, 6_000);
    if (wait) this.#advance(typing);
    const at = wait ? this.#now : this.#now + typing;
    const messageId = newId(Math.round(at));
    const taskId = this.#in.tasks[this.#position]?.id ?? '';
    this.#server(
      m,
      'chat.message',
      { messageId, taskId, text: this.#random.pick(lines) },
      at,
      messageId,
    );
  }

  #sync(m: Member): void {
    const at = m.nextSyncAt - m.arrival.startMs;
    m.browser.push(syncAt(at, m.clockOffsetMs, m.rttMs, this.#random));
    m.nextSyncAt += SYNC_EVERY_MS;
  }

  #browser<T extends EventType>(m: Member, type: T, payload: PayloadOf<T>, at = this.#now): void {
    m.browser.push({ at: round3(at - m.arrival.startMs), type, payload } as Timed);
  }

  #server<T extends EventType>(
    m: Member,
    type: T,
    payload: PayloadOf<T>,
    at = this.#now,
    eventId?: string,
  ): void {
    m.server.push(
      memberEvent(m.session, this.#groupId, type, payload, new Date(Math.round(at)), eventId),
    );
  }

  #member(participantId: string): Member {
    const m = this.#members.find((x) => x.participantId === participantId);
    if (!m) throw new Error('No such member.');
    return m;
  }

  #active(): Member[] {
    return this.#members.filter((m) => !m.finished);
  }
}

/** Inserts the pair demo. Counters are set so people who try it get P020 and G010 onwards. */
export async function insertPairsDemo(c: Collections, demo: PairsDemo): Promise<void> {
  demo.taskSet.slug = await taskSetSlug(c, demo.taskSet.slug);
  demo.study.slug = await studySlug(c, demo.study.slug);
  await c.taskSets.insertOne(demo.taskSet);
  await c.studies.insertOne(demo.study);
  await c.conditions.insertMany(demo.conditions);
  await c.allocations.insertMany(demo.allocations);
  await c.counters.insertMany([
    { _id: `participants:${demo.study._id}`, seq: demo.participants.length },
    { _id: `groups:${demo.study._id}`, seq: demo.groups.length },
  ]);
  await c.participants.insertMany(demo.participants.map((p) => p.participant));
  await c.consents.insertMany(demo.participants.map((p) => p.consent));
  await c.sessions.insertMany(demo.sessions);
  await c.groups.insertMany(demo.groups);
  await c.events.insertMany(demo.events);
}
