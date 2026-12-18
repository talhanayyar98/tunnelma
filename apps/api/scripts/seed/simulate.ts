/**
 * Simulates one participant's session and returns the events their browser would have sent.
 *
 * A hidden state drives it: a profile (fluent, steady or struggling) sets how fast they type, how
 * often they slip and how long they think, and a strain level (0 to 1) rises with failed runs and
 * falls with solved tasks. Strain makes them slower and more likely to leave the tab, and it
 * shapes their check-in answers. Code really runs, through the same Python harness as the
 * browser, so runs, errors and test results match the code in the snapshots.
 *
 * Timing follows the web app: edits grouped per second, a snapshot every 30 s if the code changed,
 * idle after 30 s without an edit, a clock sync every minute and when the tab comes back, and the
 * check-in rules of apps/web/src/lib/checkins/scheduler.ts, mirrored below.
 */
import type { CheckinConfig, EventType, PayloadOf } from '@tunnelma/shared';
import {
  IDLE_THRESHOLD_MS,
  RUN_OUTPUT_LIMIT,
  SIGNAL_WINDOW_MS,
  newId,
  testsOf,
} from '@tunnelma/shared';
import type { TaskSource } from '@tunnelma/tasks';
import type { HarnessResult } from '@tunnelma/tasks/harness';

import type { CodeChange, SlipKind } from './code';
import { applyChange, keystrokes, personalStyle, slip } from './code';
import type { Random } from './random';
import type { SignalTraits } from './signals';
import { faceWindow, mouseWindow, signalTraits } from './signals';

export type Profile = 'fluent' | 'steady' | 'struggling';

export interface Persona {
  profile: Profile;
  /** Reloads the page on this task (index from 0). */
  reloadAt?: number;
  /** Loses the network on this task. */
  offlineAt?: number;
  /** Closes the tab after the first run on this task; the server ends the session later. */
  closeAt?: number;
  /** Server time minus device time. Default: a few hundred ms either way. */
  clockOffsetMs?: number;
}

export type RunPython = (code: string, tests: string) => HarnessResult;

export interface SimInput {
  persona: Persona;
  tasks: TaskSource[];
  checkins: CheckinConfig;
  random: Random;
  run: RunPython;
  /** Server time of the session start, ms since the epoch. Used for ids. */
  startMs: number;
  /** Scheduled session number, from 1. */
  sessionIndex: number;
  /**
   * Lab signals the participant agreed to, made up every 5 s from the hidden strain. They draw
   * from their own random stream, so the rest of the session is the same with or without them.
   */
  signals?: { face: boolean; mouse: boolean; random: Random };
}

export type Timed = {
  [T in EventType]: {
    at: number;
    type: T;
    payload: PayloadOf<T>;
    /** Only on events the server makes: session time when it stored them. */
    serverAt?: number;
  };
}[EventType];

export interface SimResult {
  /** Events in time order; `at` is ms since the session started (clientMono). */
  events: Timed[];
  /** When the page loaded: 0, then after each reload. Clock offsets start again there. */
  loads: number[];
  offline: { from: number; to: number }[];
  clockOffsetMs: number;
  rttMs: number;
  ending: 'finished' | 'left' | 'timeout';
  solved: number;
  checkins: number;
}

interface Habits {
  cps: [number, number];
  typo: number;
  readSec: [number, number];
  thinkSec: [number, number];
  /** Chance that the first attempt at a task has a slip… */
  slip: number;
  /** …multiplied by this for each further attempt. */
  learning: number;
  slips: Record<SlipKind, number>;
  /** Failed runs on one task before moving on. */
  patience: number;
  /** Chance of leaving the tab after a failed run, to look something up. */
  lookUp: number;
  dismiss: number;
  answerSec: number;
  strain: number;
  maxMinutes: number;
}

const HABITS: Record<Profile, Habits> = {
  fluent: {
    cps: [4.5, 6.5],
    typo: 0.02,
    readSec: [15, 35],
    thinkSec: [4, 15],
    slip: 0.3,
    learning: 0.35,
    slips: { syntax: 2, name: 1, logic: 3, type: 1 },
    patience: 12,
    lookUp: 0.05,
    dismiss: 0.06,
    answerSec: 2.2,
    strain: 0.1,
    maxMinutes: 60,
  },
  steady: {
    cps: [2.8, 4.2],
    typo: 0.04,
    readSec: [25, 60],
    thinkSec: [10, 35],
    slip: 0.5,
    learning: 0.55,
    slips: { syntax: 2, name: 2, logic: 4, type: 1 },
    patience: 10,
    lookUp: 0.15,
    dismiss: 0.08,
    answerSec: 3,
    strain: 0.25,
    maxMinutes: 60,
  },
  struggling: {
    cps: [1.6, 2.8],
    typo: 0.07,
    readSec: [40, 110],
    thinkSec: [25, 120],
    slip: 0.75,
    learning: 0.75,
    slips: { syntax: 4, name: 3, logic: 5, type: 2 },
    patience: 6,
    lookUp: 0.3,
    dismiss: 0.15,
    answerSec: 3.8,
    strain: 0.4,
    maxMinutes: 40,
  },
};

const DIFFICULTY = { easy: 0.8, medium: 1.15, hard: 1.4 } as const;

/** How each answer moves the valence and arousal sliders, on top of strain. */
const MOOD: Record<string, [number, number]> = {
  engaged: [0.8, 0.5],
  curious: [0.8, 0.8],
  neutral: [0, -0.5],
  confused: [-0.8, 0.3],
  frustrated: [-1.8, 1.2],
  bored: [-1, -1.8],
};
const SNAPSHOT_INTERVAL_MS = 30_000;
const SYNC_INTERVAL_MS = 60_000;

const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

type TaskOutcome = 'solved' | 'skipped' | 'stop' | 'closed';

export function simulate(input: SimInput): SimResult {
  return new Session(input).play();
}

class Session {
  readonly #in: SimInput;
  readonly #random: Random;
  readonly #habits: Habits;
  readonly #style: (code: string) => string;
  readonly #cps: number;
  readonly #out: Timed[] = [];
  readonly #loads = [0];
  readonly #offline: { from: number; to: number }[] = [];
  readonly #clockOffsetMs: number;
  readonly #rttMs: number;
  readonly #lab: { face: boolean; mouse: boolean; random: Random; traits: SignalTraits } | null;

  /** Session time (clientMono). */
  #t = 0;
  #scheduler: Scheduler;
  #strain: number;
  #failStreak = 0;
  #lastFailure: 'error' | 'tests' | null = null;
  /** Tasks solved at the first try in a row: fluent participants get bored. */
  #ease = 0;
  #checkins = 0;
  #solved = 0;
  #offlineFrom: number | null = null;
  #nextSyncAt = 0;
  #inCheckin = false;
  /** The tab is visible (false while the participant is in another tab, or reloading). */
  #visible = true;
  /** When the next signal window closes. */
  #nextWindowAt = Infinity;

  // The task on screen and its editor.
  #taskId = '';
  #code = '';
  #docVersion = 0;
  #pending: CodeChange[] = [];
  #snapshotVersion = 0;
  #nextSnapshotAt = 0;
  #lastEditAt = 0;
  #idle = false;
  #focused = false;

  constructor(input: SimInput) {
    this.#in = input;
    this.#random = input.random;
    this.#habits = HABITS[input.persona.profile];
    this.#style = personalStyle(this.#random);
    this.#cps = this.#random.between(...this.#habits.cps);
    this.#strain = this.#habits.strain;
    this.#clockOffsetMs = round3(input.persona.clockOffsetMs ?? this.#random.normal(0, 250));
    this.#rttMs = this.#random.between(20, 90);
    this.#scheduler = new Scheduler(input.checkins, this.#random);
    const signals = input.signals;
    this.#lab =
      signals && (signals.face || signals.mouse)
        ? { ...signals, traits: signalTraits(signals.random) }
        : null;
  }

  play(): SimResult {
    const { tasks } = this.#in;
    this.#pageLoaded();
    this.#emit('session.start', {
      sessionIndex: this.#in.sessionIndex,
      taskIds: tasks.map((t) => t.id),
    });
    this.#sync(5);

    let ending: SimResult['ending'] = 'left';
    for (const [index, task] of tasks.entries()) {
      const outcome = this.#task(task, index);
      if (outcome === 'closed') ending = 'timeout';
      if (outcome === 'stop' || outcome === 'closed') break;
    }

    if (ending !== 'timeout') {
      ending = this.#solved === tasks.length ? 'finished' : 'left';
      this.#flush();
      this.#pass(this.#random.between(2000, 6000));
      this.#focus(false); // clicked Finish
      this.#pass(this.#random.between(1000, 3500)); // confirmed
      this.#endIdle();
      this.#emit('session.end', { reason: ending });
    }
    this.#goOnline();

    return {
      events: this.#out.sort((a, b) => a.at - b.at),
      loads: this.#loads,
      offline: this.#offline,
      clockOffsetMs: this.#clockOffsetMs,
      rttMs: round3(this.#rttMs),
      ending,
      solved: this.#solved,
      checkins: this.#checkins,
    };
  }

  #task(task: TaskSource, index: number): TaskOutcome {
    const { persona, tasks } = this.#in;
    const solution = this.#style(task.solution);
    this.#open(task, index, task.starterCode, 0);
    this.#pass(this.#random.between(...this.#habits.readSec) * 1000 * (1 + this.#strain * 0.3));
    if (persona.offlineAt === index) this.#goOffline();

    let again = false;
    for (let attempt = 0; ; attempt += 1) {
      if (this.#t > this.#habits.maxMinutes * 60_000) return 'stop';
      if (!again) this.#typeTo(this.#attempt(task, solution, attempt));
      again = false;
      if (persona.reloadAt === index && attempt === 0) this.#reload(task, index);

      const passed = this.#run(task);
      if (this.#offlineFrom !== null) {
        this.#pass(this.#random.between(5000, 20_000));
        this.#goOnline();
      }
      if (persona.closeAt === index) {
        this.#pass(this.#random.between(2500, 8000));
        this.#flush();
        this.#emit('page.state', { state: 'pagehide' });
        this.#nudge();
        this.#emit('page.state', { state: 'hidden' });
        return 'closed';
      }
      if (passed) {
        this.#ease = attempt === 0 ? this.#ease + 1 : 0;
        this.#pass(this.#random.between(2000, 7000));
        if (index + 1 < tasks.length) this.#leaveTask();
        return 'solved';
      }

      this.#ease = 0;
      this.#pass(this.#random.between(2500, 8000)); // reading the output
      if (attempt + 1 >= this.#habits.patience) {
        if (this.#strain > 0.75 && this.#random.chance(0.5)) return 'stop';
        if (index + 1 < tasks.length) this.#leaveTask();
        return 'skipped';
      }
      // Under strain, people often change a little, or nothing, and run again at once.
      if (this.#random.chance(0.1 + 0.5 * this.#strain)) {
        again = this.#random.chance(0.3);
        this.#pass(this.#random.between(1500, 6000));
        continue;
      }
      this.#pass(this.#random.between(...this.#habits.thinkSec) * 1000 * (1 + this.#strain));
      if (this.#random.chance(this.#habits.lookUp * (1 + this.#strain))) {
        this.#away(this.#random.between(20, 150) * 1000);
      }
    }
  }

  /** The code the participant means to run on this attempt. */
  #attempt(task: TaskSource, solution: string, attempt: number): string {
    // Struggling participants often run the starter code first, to see what it does.
    if (attempt === 0 && this.#in.persona.profile === 'struggling' && this.#random.chance(0.4)) {
      return this.#code;
    }
    const chance =
      this.#habits.slip * DIFFICULTY[task.difficulty] * this.#habits.learning ** attempt +
      this.#strain * 0.1;
    if (!this.#random.chance(clamp(chance, 0, 0.95))) return solution;
    for (let tries = 0; tries < 4; tries += 1) {
      const wrong = slip(task.solution, this.#random.weighted(this.#habits.slips), this.#random);
      if (wrong !== null) return this.#style(wrong);
    }
    return solution;
  }

  // ----- Editor -----

  #open(task: TaskSource, index: number, code: string, docVersion: number): void {
    this.#taskId = task.id;
    this.#code = code;
    this.#docVersion = docVersion;
    this.#snapshotVersion = docVersion;
    this.#lastEditAt = this.#t;
    this.#idle = false;
    this.#nextSnapshotAt = this.#t + SNAPSHOT_INTERVAL_MS;
    this.#emit('task.open', {
      taskId: task.id,
      taskVersion: task.version,
      position: index + 1,
      total: this.#in.tasks.length,
    });
    this.#emit('code.snapshot', { taskId: task.id, docVersion, reason: 'open', code });
  }

  #typeTo(target: string): void {
    if (target === this.#code) return;
    if (!this.#focused) this.#pass(this.#random.between(300, 900)); // clicks into the editor
    const habits = {
      cps: this.#cps * (1 - this.#strain * 0.3),
      typo: this.#habits.typo * (1 + this.#strain),
      hesitation: 1 + this.#strain,
    };
    for (const key of keystrokes(this.#code, target, habits, this.#random)) {
      this.#pass(key.delayMs);
      this.#edit(key.change);
    }
  }

  #edit(change: CodeChange): void {
    this.#focus(true);
    this.#endIdle();
    this.#code = applyChange(this.#code, change);
    this.#docVersion += 1;
    this.#pending.push(change);
    this.#lastEditAt = this.#t;
    this.#scheduler.edited();
  }

  /** Logs the edits of the past second, as the editor does on every tick and before a run. */
  #flush(): void {
    if (!this.#pending.length) return;
    this.#emit('code.edit', {
      taskId: this.#taskId,
      docVersion: this.#docVersion,
      changes: this.#pending,
    });
    this.#pending = [];
  }

  #focus(focused: boolean): void {
    if (this.#focused === focused) return;
    this.#focused = focused;
    this.#emit('editor.focus', { taskId: this.#taskId, focused });
  }

  #endIdle(): void {
    if (!this.#idle) return;
    this.#idle = false;
    this.#emit('editor.idle', {
      taskId: this.#taskId,
      state: 'end',
      idleMs: round3(this.#t - this.#lastEditAt),
    });
  }

  #leaveTask(): void {
    this.#flush();
    this.#focus(false); // clicked the next task
    this.#endIdle();
    this.#nudge();
  }

  // ----- Runs -----

  /** Runs the code; returns whether every test passed. */
  #run(task: TaskSource): boolean {
    this.#flush();
    if (this.#random.chance(0.3)) this.#focus(false); // clicked Run rather than Ctrl+Enter
    const runId = this.#id();
    const taskId = task.id;
    const docVersion = this.#docVersion;
    this.#emit('code.snapshot', { taskId, docVersion, reason: 'run', code: this.#code });
    this.#snapshotVersion = docVersion;

    const result = this.#in.run(this.#code, testsOf(task));
    const durationMs = round3(this.#random.between(5, 35));
    this.#pass(durationMs + this.#random.between(1, 5));
    const cut = (text: string): { text: string; truncated: boolean } => ({
      text: text.slice(0, RUN_OUTPUT_LIMIT),
      truncated: text.length > RUN_OUTPUT_LIMIT,
    });
    const stdout = cut(result.stdout);
    const stderr = cut(result.stderr);
    this.#emit('code.run', {
      taskId,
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
      this.#emit('code.error', {
        taskId,
        runId,
        errorType: result.error.type.slice(0, 100),
        message: result.error.message.slice(0, 2_000),
        ...(line !== null && line >= 1 && { line }),
      });
    }
    if (result.status === 'ok') {
      this.#emit('test.result', {
        taskId,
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
    if (passed) {
      this.#solved += 1;
      this.#strain *= 0.45;
      this.#failStreak = 0;
      this.#lastFailure = null;
    } else {
      this.#strain = clamp(this.#strain + 0.12 + 0.04 * this.#failStreak, 0, 1);
      this.#failStreak += 1;
      this.#lastFailure = result.status === 'ok' ? 'tests' : 'error';
    }
    const cue = this.#scheduler.runFinished(!passed);
    if (cue) this.#checkin(cue);
    return passed;
  }

  // ----- Check-ins -----

  #checkin(cue: Cue): void {
    const { checkins } = this.#in;
    const checkinId = this.#id();
    this.#checkins += 1;
    this.#emit('checkin.shown', { checkinId, ...cue, taskId: this.#taskId });
    this.#scheduler.opened();
    this.#inCheckin = true;

    const outcome = this.#random.weighted({
      answered: 1 - this.#habits.dismiss - 0.03,
      dismissed: this.#habits.dismiss * (1 + this.#strain),
      expired: 0.03,
    });
    const rtMs = round3(
      outcome === 'expired'
        ? checkins.expireSec * 1000
        : Math.max(
            750,
            this.#habits.answerSec * 1000 * Math.exp(this.#random.normal(0, 0.35)) +
              (checkins.sliders && outcome === 'answered' ? 2500 : 0),
          ),
    );
    this.#pass(rtMs);
    if (outcome !== 'expired') this.#focus(false); // clicked the card
    this.#emit('checkin.response', {
      checkinId,
      outcome,
      ...(outcome === 'answered' && this.#answer()),
      rtMs,
    });
    this.#inCheckin = false;
    this.#scheduler.closed();
  }

  /** The answer follows the hidden state, with some noise. */
  #answer(): { itemId: string; valence?: number; arousal?: number } {
    const s = this.#strain;
    const failing = this.#failStreak > 0;
    const weights: Record<string, number> = {
      engaged: 3 * (1 - s),
      curious: 1.2 * (1 - s) * (failing ? 1 : 1.4),
      neutral: 1.2,
      confused: 0.3 + 3 * s * (failing ? 1.2 : 0.6) * (this.#lastFailure === 'tests' ? 1.3 : 1),
      frustrated: 0.1 + 5 * s ** 2,
      bored: 0.15 + (this.#in.persona.profile === 'fluent' ? 0.5 * this.#ease : 0),
    };
    const itemId = this.#random.weighted(
      Object.fromEntries(this.#in.checkins.items.map((item) => [item.id, weights[item.id] ?? 1])),
    );
    if (!this.#in.checkins.sliders || !this.#random.chance(0.9)) return { itemId };
    const [valence, arousal] = MOOD[itemId] ?? [0, 0];
    const scale = (n: number): number => clamp(Math.round(n), 1, 9);
    return {
      itemId,
      valence: scale(this.#random.normal(6.5 - 4 * s + valence, 0.8)),
      arousal: scale(this.#random.normal(3.5 + 3 * s + arousal, 0.9)),
    };
  }

  // ----- Page -----

  #pageLoaded(): void {
    this.#emit('page.state', { state: 'visible' });
    // Signals start with the tasks: after the camera check, which takes a few seconds.
    if (this.#lab) {
      this.#nextWindowAt = this.#t + this.#lab.random.between(4_000, 12_000) + SIGNAL_WINDOW_MS;
    }
    this.#scheduler = new Scheduler(this.#in.checkins, this.#random);
    this.#focused = false;
    this.#nextSyncAt = this.#t + SYNC_INTERVAL_MS;
  }

  /** The participant switches to another tab for a while. */
  #away(ms: number): void {
    this.#flush();
    const hadFocus = this.#focused;
    this.#emit('page.state', { state: 'blur' });
    this.#focus(false);
    this.#nudge();
    this.#emit('page.state', { state: 'hidden' });
    this.#pass(ms, false);
    this.#emit('page.state', { state: 'visible' });
    this.#nudge();
    this.#emit('page.state', { state: 'focus' });
    if (hadFocus) this.#focus(true);
    this.#sync(5);
  }

  #reload(task: TaskSource, index: number): void {
    this.#nextWindowAt = Infinity;
    this.#flush();
    this.#endIdle();
    this.#emit('page.state', { state: 'pagehide' });
    this.#nudge();
    this.#emit('page.state', { state: 'hidden' });
    this.#pass(this.#random.between(1200, 3500), false);
    this.#loads.push(this.#t);
    this.#pageLoaded();
    this.#open(task, index, this.#code, this.#docVersion);
    this.#sync(5);
    this.#pass(this.#random.between(2000, 5000));
  }

  #goOffline(): void {
    if (this.#offlineFrom !== null) return;
    this.#emit('page.state', { state: 'offline' });
    this.#offlineFrom = this.#t;
  }

  #goOnline(): void {
    if (this.#offlineFrom === null) return;
    this.#emit('page.state', { state: 'online' });
    this.#offline.push({ from: this.#offlineFrom, to: this.#t });
    this.#offlineFrom = null;
  }

  /** One round of clock readings, one after another; none while offline. */
  #sync(readings: number): void {
    if (this.#offlineFrom !== null) return;
    let at = this.#t + this.#random.between(5, 40);
    const list = Array.from({ length: readings }, () => {
      const rttMs = round3(Math.max(4, this.#rttMs * Math.exp(this.#random.normal(0, 0.3))));
      at += rttMs;
      return { offsetMs: round3(this.#clockOffsetMs + this.#random.normal(0, rttMs * 0.2)), rttMs };
    });
    this.#emit('clock.sync', { readings: list, estimateMs: estimateOffset(list) }, at);
  }

  // ----- Time -----

  /** Time passes; the page's timers tick every second. */
  #pass(ms: number, visible = true): void {
    const end = this.#t + Math.max(0, ms);
    const wasVisible = this.#visible;
    this.#visible = visible;
    while (this.#t < end) {
      const tick = Math.floor(this.#t / 1000) * 1000 + 1000;
      const next = Math.min(end, tick);
      const step = next - this.#t;
      this.#t = next;
      const cue = visible ? this.#scheduler.advance(step) : null;
      if (this.#t === tick) this.#tick();
      if (cue && !this.#inCheckin) this.#checkin(cue);
    }
    this.#visible = wasVisible;
  }

  #tick(): void {
    this.#flush();
    if (this.#t >= this.#nextWindowAt) {
      this.#signalWindows();
      this.#nextWindowAt += SIGNAL_WINDOW_MS;
    }
    if (this.#taskId && !this.#idle && this.#t - this.#lastEditAt >= IDLE_THRESHOLD_MS) {
      this.#idle = true;
      this.#emit('editor.idle', {
        taskId: this.#taskId,
        state: 'start',
        idleMs: IDLE_THRESHOLD_MS,
      });
    }
    if (this.#t >= this.#nextSnapshotAt) {
      this.#nextSnapshotAt += SNAPSHOT_INTERVAL_MS;
      if (this.#docVersion !== this.#snapshotVersion) {
        this.#emit('code.snapshot', {
          taskId: this.#taskId,
          docVersion: this.#docVersion,
          reason: 'interval',
          code: this.#code,
        });
        this.#snapshotVersion = this.#docVersion;
      }
    }
    if (this.#t >= this.#nextSyncAt) {
      this.#nextSyncAt += SYNC_INTERVAL_MS;
      this.#sync(3);
    }
  }

  /** The signal windows that close now, from what happened in the last 5 s. */
  #signalWindows(): void {
    const lab = this.#lab;
    if (!lab) return;
    const start = this.#t - SIGNAL_WINDOW_MS;
    let edits = 0;
    let runs = 0;
    let checkin = false;
    // Events are pushed in about time order; a few, such as clock syncs, are a little ahead.
    for (let i = this.#out.length - 1; i >= 0; i--) {
      const e = this.#out[i];
      if (!e || e.at < start - SIGNAL_WINDOW_MS) break;
      if (e.at < start || e.at >= this.#t) continue;
      if (e.type === 'code.edit') edits += 1;
      else if (e.type === 'code.run') runs += 1;
      else if (e.type === 'checkin.response') checkin = true;
    }
    const ctx = { start, strain: this.#strain, hidden: !this.#visible, edits, runs, checkin };
    if (lab.face) this.#emit('signal.face', faceWindow(lab.random, lab.traits, ctx));
    if (lab.mouse) this.#emit('signal.mouse', mouseWindow(lab.random, lab.traits, ctx));
  }

  /** A few ms between events that happen together. */
  #nudge(): void {
    this.#pass(this.#random.between(0.3, 4));
  }

  #emit<T extends EventType>(type: T, payload: PayloadOf<T>, at = this.#t): void {
    this.#out.push({ at: round3(at), type, payload } as Timed);
  }

  /** An id made now on the participant's device. */
  #id(): string {
    return newId(Math.floor(this.#in.startMs + this.#t - this.#clockOffsetMs));
  }
}

/** Median offset of the faster half of the readings, as apps/web/src/lib/logger/clock-sync.ts. */
export function estimateOffset(readings: { offsetMs: number; rttMs: number }[]): number {
  const fastest = [...readings]
    .sort((a, b) => a.rttMs - b.rttMs)
    .slice(0, Math.ceil(readings.length / 2))
    .map((r) => r.offsetMs)
    .sort((a, b) => a - b);
  const mid = Math.floor(fastest.length / 2);
  const median =
    fastest.length % 2 ? fastest[mid] : ((fastest[mid - 1] ?? 0) + (fastest[mid] ?? 0)) / 2;
  return round3(median ?? 0);
}

interface Cue {
  trigger: 'timer' | 'failed_runs' | 'idle_after_error';
  reason: string;
}

function formatSeconds(sec: number): string {
  return sec % 60 === 0 ? `${String(sec / 60)} min` : `${String(sec)} s`;
}

/** The check-in rules of apps/web/src/lib/checkins/scheduler.ts. Time is task time. */
class Scheduler {
  readonly #config: CheckinConfig;
  readonly #random: Random;
  #t = 0;
  #nextTimerAt: number;
  #lastClosedAt = Number.NEGATIVE_INFINITY;
  #open = false;
  #failures: number[] = [];
  #error: { at: number; lastEditAt: number; cued: boolean } | null = null;

  constructor(config: CheckinConfig, random: Random) {
    this.#config = config;
    this.#random = random;
    this.#nextTimerAt = this.#delay();
  }

  advance(ms: number): Cue | null {
    this.#t += ms;
    const { idleAfterError, intervalSec } = this.#config;
    const error = this.#error;
    if (idleAfterError.enabled && error && !error.cued) {
      if (this.#t - Math.max(error.at, error.lastEditAt) >= idleAfterError.idleSec * 1000) {
        error.cued = true;
        if (this.#mayShow()) {
          return {
            trigger: 'idle_after_error',
            reason: `No editing for ${formatSeconds(idleAfterError.idleSec)} after a failed run`,
          };
        }
      }
    }
    if (this.#t >= this.#nextTimerAt && this.#mayShow()) {
      return {
        trigger: 'timer',
        reason: `Regular check-in, about every ${formatSeconds(intervalSec)} of task time`,
      };
    }
    return null;
  }

  runFinished(failed: boolean): Cue | null {
    if (!failed) {
      this.#failures = [];
      this.#error = null;
      return null;
    }
    this.#error = { at: this.#t, lastEditAt: this.#t, cued: false };
    const { failedRuns } = this.#config;
    if (!failedRuns.enabled) return null;
    const windowStart = this.#t - failedRuns.windowSec * 1000;
    this.#failures = [...this.#failures.filter((at) => at >= windowStart), this.#t];
    if (this.#failures.length < failedRuns.count || !this.#mayShow()) return null;
    this.#failures = [];
    return {
      trigger: 'failed_runs',
      reason: `${String(failedRuns.count)} failed runs in ${formatSeconds(failedRuns.windowSec)}`,
    };
  }

  edited(): void {
    if (this.#error) this.#error.lastEditAt = this.#t;
  }

  opened(): void {
    this.#open = true;
  }

  closed(): void {
    this.#open = false;
    this.#lastClosedAt = this.#t;
    this.#nextTimerAt = this.#t + this.#delay();
  }

  #mayShow(): boolean {
    return (
      this.#config.enabled &&
      !this.#open &&
      this.#t - this.#lastClosedAt >= this.#config.minGapSec * 1000
    );
  }

  #delay(): number {
    const { intervalSec, jitterSec } = this.#config;
    return Math.max(1, intervalSec + (this.#random.next() * 2 - 1) * jitterSec) * 1000;
  }
}
