/**
 * Everything the task view does, without React: which task is open, edits, runs, check-ins and
 * the events they produce. The page renders its state and passes on what the student does.
 */
import type {
  CheckinConfig,
  EventType,
  HintShownPayload,
  LivePrompt,
  PayloadOf,
  SharedRun,
  Task,
} from '@tunnelma/shared';
import { IDLE_THRESHOLD_MS, newId, testsOf } from '@tunnelma/shared';

import { CheckinScheduler } from '../checkins/scheduler';
import type { CheckinCue } from '../checkins/scheduler';
import type { EditorChange } from '../editor/changes';
import { EditBuffer, IdleTracker, toCodeChanges } from '../editor/changes';
import type { RunAnswer } from '../live/group-live';
import { round3 } from '../logger/clock';
import { isSolved, runPayloads, sharedRun } from '../runner/run-events';
import type { CodeRunner, RunResult } from '../runner/types';
import type { OpenHint, OpenPrompt, Work, WorkStore } from './work';
import { SEEN_PROMPTS_KEPT } from './work';

/** The part of the logger the controller uses. */
export interface EventLog {
  log<T extends EventType>(type: T, payload: PayloadOf<T>): string | null;
  /** Session time in ms. */
  now(): number;
}

export interface OpenCheckin {
  id: string;
  trigger: CheckinCue['trigger'];
  reason: string;
  /** Session time the card appeared. */
  shownAt: number;
}

/** In a group session: what the controller asks of the live connection. */
export interface GroupLink {
  /**
   * Asks whether a run may start (`confirmed`: after "Run now"): the shared code's version, or a
   * prompt to read first; null without a connection.
   */
  requestRun(runId: string, taskId: string, confirmed?: boolean): Promise<RunAnswer | null>;
  /** Shows a run's result to the others. */
  shareRun(run: SharedRun): void;
  /** Moves the whole group to another task; false without a connection. */
  goto(position: number): boolean;
}

export interface GroupStart {
  link: GroupLink;
  /** The task on screen and the tasks solved, as the server has them. */
  position: number;
  solved: readonly string[];
}

export interface StudyState {
  position: number;
  solved: Readonly<Record<string, boolean>>;
  results: Readonly<Record<string, RunResult | undefined>>;
  /** Group sessions: who made the run shown for a task (empty: this participant). */
  runBy: Readonly<Record<string, string | undefined>>;
  /** Something the student tried that could not happen, such as a run without a connection. */
  problem: string | null;
  running: boolean;
  runner: 'loading' | 'ready' | 'failed';
  /** Why the runner could not start. */
  runnerError: string | null;
  checkin: OpenCheckin | null;
  /** Hints on screen for the task, oldest first. */
  hints: readonly OpenHint[];
  /** Group sessions: collaboration prompts on screen, oldest first. */
  prompts: readonly OpenPrompt[];
  /** This member's run that waits for "Run now" on an explain-before-run prompt. */
  waitingRun: { runId: string; taskId: string; triggerId: string } | null;
  finished: boolean;
}

export interface CheckinAnswer {
  itemId: string;
  valence?: number;
  arousal?: number;
}

/** Answers this soon after the card appears are ignored: the click was meant for the editor. */
export const CHECKIN_ANSWER_DELAY_MS = 700;
const SNAPSHOT_INTERVAL_MS = 30_000;
const TICK_MS = 1_000;

export interface StudyControllerOptions {
  sessionId: string;
  tasks: readonly Task[];
  checkins: CheckinConfig;
  logger: EventLog;
  runner: CodeRunner;
  store: WorkStore;
  isVisible?: () => boolean;
  random?: () => number;
  /**
   * A group session: the server records the shared code (edits and snapshots), the task on screen
   * is the group's, and runs are shown to every member.
   */
  group?: GroupStart;
}

const OFFLINE_PROBLEM =
  'You are not connected to your group at the moment. Try again when the connection is back.';

export class StudyController {
  readonly #o: StudyControllerOptions;
  readonly #scheduler: CheckinScheduler;
  readonly #buffers = new Map<string, EditBuffer>();
  readonly #snapshotVersion = new Map<string, number>();
  readonly #drafts = new Map<string, string>();
  readonly #listeners = new Set<() => void>();
  /** Hints shown in this page, so one that arrives twice appears once. */
  readonly #seenHints = new Set<string>();
  /** Prompts shown, oldest first (the latest few are kept across reloads). */
  readonly #seenPrompts: string[] = [];
  #idle: IdleTracker;
  #state: StudyState;
  #read: (taskId: string) => string | null = () => null;
  #timer: ReturnType<typeof setInterval> | undefined;
  #started = false;
  #lastSnapshotAt: number;

  constructor(options: StudyControllerOptions) {
    this.#o = options;
    this.#scheduler = new CheckinScheduler(options.checkins, options.random);
    const saved = options.store.load(options.sessionId);
    const solved: Record<string, boolean> = {};
    for (const task of options.tasks) {
      const draft = saved?.tasks[task.id];
      this.#buffers.set(task.id, new EditBuffer(draft?.docVersion ?? 0));
      if (draft) this.#drafts.set(task.id, draft.code);
      solved[task.id] = draft?.solved ?? false;
    }
    const group = options.group;
    if (group) for (const taskId of group.solved) solved[taskId] = true;
    const position = Math.min(
      group?.position ?? saved?.position ?? 0,
      Math.max(0, options.tasks.length - 1),
    );
    const hints = (saved?.hints ?? []).filter((h) => h.taskId === options.tasks[position]?.id);
    for (const hint of saved?.hints ?? []) this.#seenHints.add(hint.hintId);
    this.#seenPrompts.push(...(saved?.seenPrompts ?? []));
    this.#state = {
      position,
      solved,
      results: {},
      runBy: {},
      problem: null,
      running: false,
      runner: 'loading',
      runnerError: null,
      checkin: null,
      hints,
      prompts: group ? (saved?.prompts ?? []) : [],
      waitingRun: null,
      finished: false,
    };
    this.#idle = new IdleTracker(options.logger.now());
    this.#lastSnapshotAt = options.logger.now();
    options.runner.ready().then(
      () => {
        this.#set({ runner: 'ready' });
      },
      (error: unknown) => {
        this.#set({
          runner: 'failed',
          runnerError: error instanceof Error ? error.message : String(error),
        });
      },
    );
  }

  // --- For React (useSyncExternalStore) ---

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getState = (): StudyState => this.#state;

  get tasks(): readonly Task[] {
    return this.#o.tasks;
  }

  get task(): Task | undefined {
    return this.#o.tasks[this.#state.position];
  }

  // --- Lifecycle ---

  /** Opens the current task (the first time) and starts the one-second tick. */
  start(): void {
    if (this.#timer !== undefined || !this.task || this.#state.finished) return;
    if (!this.#started) this.#opened();
    this.#started = true;
    this.#timer = setInterval(() => {
      this.tick();
    }, TICK_MS);
  }

  stop(): void {
    if (this.#timer !== undefined) clearInterval(this.#timer);
    this.#timer = undefined;
  }

  /** The editor calls this once it exists, so runs and snapshots read the code from it. */
  attachEditor(read: (taskId: string) => string | null): void {
    this.#read = read;
  }

  /** The code a task starts with in the editor: the saved draft, or the starter code. */
  initialCode(taskId: string): string {
    return (
      this.#drafts.get(taskId) ?? this.#o.tasks.find((t) => t.id === taskId)?.starterCode ?? ''
    );
  }

  /** Once a second: edits, idle time, snapshots, check-ins. Public for tests. */
  tick(): void {
    const task = this.task;
    if (!task || this.#state.finished) return;
    const now = this.#o.logger.now();
    this.#flushEdits();
    if (this.#idle.check(now)) {
      this.#log('editor.idle', { taskId: task.id, state: 'start', idleMs: IDLE_THRESHOLD_MS });
    }
    if (!this.#o.group && now - this.#lastSnapshotAt >= SNAPSHOT_INTERVAL_MS) {
      this.#lastSnapshotAt = now;
      if (this.#snapshotVersion.get(task.id) !== this.#buffer(task.id).version) {
        this.#snapshot(task.id, 'interval');
      }
    }
    const open = this.#state.checkin;
    if (open && now - open.shownAt >= this.#o.checkins.expireSec * 1000) {
      this.#closeCheckin('expired');
    }
    if (this.#o.isVisible?.() ?? true) {
      const cue = this.#scheduler.advance(TICK_MS);
      if (cue) this.#openCheckin(cue);
    }
  }

  // --- What the student does ---

  edited(changes: readonly EditorChange[]): void {
    const task = this.task;
    if (!task || this.#state.finished) return;
    // In a group the server records the shared code's edits, each for its author.
    if (!this.#o.group) this.#buffer(task.id).add(toCodeChanges(changes));
    this.#scheduler.edited();
    const idleMs = this.#idle.end(this.#o.logger.now());
    if (idleMs !== null) {
      this.#log('editor.idle', { taskId: task.id, state: 'end', idleMs: round3(idleMs) });
    }
  }

  focusChanged(focused: boolean): void {
    const task = this.task;
    if (task && !this.#state.finished) this.#log('editor.focus', { taskId: task.id, focused });
  }

  /** Shows another task (0-based position). In a group, asks the server to move everyone. */
  open(position: number): void {
    if (position === this.#state.position || !this.#o.tasks[position] || this.#state.finished) {
      return;
    }
    if (this.#o.group) {
      this.#set({ problem: this.#o.group.link.goto(position) ? null : OFFLINE_PROBLEM });
      return;
    }
    this.#move(position);
  }

  /** The group moved to another task; `by` is the member who moved it, if known. */
  groupMoved(position: number, by?: string): void {
    if (position === this.#state.position || !this.#o.tasks[position] || this.#state.finished) {
      return;
    }
    this.#move(position, by);
  }

  /** The group as the server has it after (re)connecting: its task and solved tasks. */
  groupJoined(group: { position: number; solved: readonly string[] }): void {
    const missing = group.solved.filter((id) => !this.#state.solved[id]);
    if (missing.length) {
      const solved = { ...this.#state.solved };
      for (const id of missing) solved[id] = true;
      this.#set({ solved });
      this.#saveWork();
    }
    this.groupMoved(group.position);
  }

  /** Another member's run finished: it shows here, and counts for this member's check-ins. */
  groupRan(by: string, run: SharedRun, solved: boolean): void {
    if (this.#state.finished || !this.#o.tasks.some((t) => t.id === run.taskId)) return;
    const result: RunResult = {
      status: run.status,
      durationMs: run.durationMs,
      stdout: run.stdout,
      stderr: run.stderr,
      error: run.error,
      tests: run.tests,
    };
    this.#set({
      results: { ...this.#state.results, [run.taskId]: result },
      runBy: { ...this.#state.runBy, [run.taskId]: by },
      ...(solved && { solved: { ...this.#state.solved, [run.taskId]: true } }),
    });
    this.#saveWork();
    const cue = this.#scheduler.runFinished(!solved);
    if (cue) this.#openCheckin(cue);
  }

  dismissProblem(): void {
    if (this.#state.problem) this.#set({ problem: null });
  }

  /**
   * Runs the code and the hidden tests. In a group the server is asked first; it may ask the
   * group to explain before the run, which then waits for "Run now" (or Run again).
   */
  async run(): Promise<void> {
    const task = this.task;
    if (!task || this.#state.running || this.#state.runner !== 'ready' || this.#state.finished) {
      return;
    }
    const waiting = this.#state.waitingRun;
    if (waiting) {
      await this.runNow(waiting.triggerId);
      return;
    }
    this.#flushEdits();
    const runId = newId();
    const group = this.#o.group;
    if (!group) {
      await this.#execute(task, runId, this.#buffer(task.id).version);
      return;
    }
    // The server records the edits so far and says which version of the shared code runs.
    this.#set({ running: true, problem: null });
    const answer = await group.link.requestRun(runId, task.id);
    if (answer === null || !this.#stillOn(task.id)) {
      this.#set({ running: false, ...(answer === null && { problem: OFFLINE_PROBLEM }) });
      return;
    }
    if (answer.kind === 'prompt') {
      this.#set({
        running: false,
        waitingRun: { runId, taskId: task.id, triggerId: answer.prompt.triggerId },
      });
      this.groupPrompt(answer.prompt);
      return;
    }
    await this.#execute(task, runId, answer.docVersion);
  }

  /** "Run now" on an explain-before-run prompt: the waiting run goes ahead. */
  async runNow(triggerId: string): Promise<void> {
    const waiting = this.#state.waitingRun;
    const group = this.#o.group;
    const task = this.task;
    if (!group || !task || waiting?.triggerId !== triggerId || this.#state.running) return;
    this.#closePrompt(triggerId, 'acknowledged');
    this.#set({ waitingRun: null, running: true, problem: null });
    const answer = await group.link.requestRun(waiting.runId, waiting.taskId, true);
    if (answer?.kind !== 'allowed' || !this.#stillOn(waiting.taskId)) {
      this.#set({ running: false, ...(answer === null && { problem: OFFLINE_PROBLEM }) });
      return;
    }
    await this.#execute(task, waiting.runId, answer.docVersion);
  }

  /** A collaboration prompt for the group: shown once, and logged as shown. */
  groupPrompt(prompt: LivePrompt): void {
    if (this.#state.finished || this.#seenPrompts.includes(prompt.triggerId)) return;
    this.#seenPrompts.push(prompt.triggerId);
    this.#seenPrompts.splice(0, Math.max(0, this.#seenPrompts.length - SEEN_PROMPTS_KEPT));
    this.#log('script.shown', {
      triggerId: prompt.triggerId,
      script: prompt.script,
      text: prompt.text,
      why: prompt.why,
    });
    // A new role swap or turn-taking nudge takes the place of the last one still on screen.
    const prompts = this.#state.prompts.filter((p) => {
      if (p.script !== prompt.script || p.script === 'explain_before_run') return true;
      this.#log('script.closed', { triggerId: p.triggerId, reason: 'replaced' });
      return false;
    });
    this.#set({ prompts: [...prompts, { ...prompt, shownAt: this.#o.logger.now() }] });
    this.#saveWork();
  }

  /** OK on a prompt. */
  acknowledgePrompt(triggerId: string): void {
    this.#closePrompt(triggerId, 'acknowledged');
  }

  /** Closing a prompt; for this member's waiting run, the run does not happen. */
  dismissPrompt(triggerId: string): void {
    this.#closePrompt(triggerId, 'dismissed');
  }

  async #execute(task: Task, runId: string, docVersion: number): Promise<void> {
    const group = this.#o.group;
    const code = this.#code(task.id);
    this.#log('code.snapshot', { taskId: task.id, docVersion, reason: 'run', code });
    this.#snapshotVersion.set(task.id, docVersion);
    this.#set({ running: true });
    let result: RunResult;
    try {
      result = await this.#o.runner.run(code, testsOf(task));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result = {
        status: 'error',
        durationMs: 0,
        stdout: '',
        stderr: message,
        error: { type: 'RunnerError', message, line: null },
        tests: [],
      };
    }
    const payloads = runPayloads(task.id, runId, docVersion, result);
    this.#log('code.run', payloads.run);
    if (payloads.error) this.#log('code.error', payloads.error);
    if (payloads.tests) this.#log('test.result', payloads.tests);
    const solved = isSolved(result);
    group?.link.shareRun(sharedRun(task.id, runId, result));
    // This member's own run: no "Run by" label.
    const runBy = Object.fromEntries(
      Object.entries(this.#state.runBy).filter(([taskId]) => taskId !== task.id),
    );
    this.#set({
      running: false,
      results: { ...this.#state.results, [task.id]: result },
      runBy,
      ...(solved && { solved: { ...this.#state.solved, [task.id]: true } }),
    });
    this.#saveWork();
    const cue = this.#scheduler.runFinished(!solved);
    if (cue) this.#openCheckin(cue);
  }

  /** Returns false if the answer came too soon after the card appeared (and was ignored). */
  answerCheckin(answer: CheckinAnswer): boolean {
    const open = this.#state.checkin;
    if (!open || this.#o.logger.now() - open.shownAt < CHECKIN_ANSWER_DELAY_MS) return false;
    this.#closeCheckin('answered', answer);
    return true;
  }

  dismissCheckin(): void {
    if (this.#state.checkin) this.#closeCheckin('dismissed');
  }

  /** Hints from the support poll. Those for the task on screen and not seen yet appear. */
  hintsArrived(hints: readonly HintShownPayload[]): void {
    const task = this.task;
    if (!task || this.#state.finished) return;
    const fresh = hints.filter((h) => h.taskId === task.id && !this.#seenHints.has(h.hintId));
    if (fresh.length === 0) return;
    for (const hint of fresh) {
      this.#seenHints.add(hint.hintId);
      this.#log('hint.shown', hint);
    }
    this.#set({ hints: [...this.#state.hints, ...fresh.map((h) => ({ ...h, rating: null }))] });
    this.#saveWork();
  }

  rateHint(hintId: string, rating: 'helpful' | 'not_helpful'): void {
    if (!this.#state.hints.some((h) => h.hintId === hintId)) return;
    this.#log('hint.rated', { hintId, rating });
    this.#set({
      hints: this.#state.hints.map((h) => (h.hintId === hintId ? { ...h, rating } : h)),
    });
    this.#saveWork();
  }

  dismissHint(hintId: string): void {
    if (!this.#state.hints.some((h) => h.hintId === hintId)) return;
    this.#log('hint.closed', { hintId, reason: 'dismissed' });
    this.#set({ hints: this.#state.hints.filter((h) => h.hintId !== hintId) });
    this.#saveWork();
  }

  /**
   * Ends the work: logs session.end and stops. Returns the reason: finished if every task was
   * solved, otherwise left. Sending the events and telling the server is up to the page.
   */
  finish(): 'finished' | 'left' {
    this.#leaveTask();
    this.#closeHints('session_end');
    this.#closePrompts('session_end');
    if (this.#state.checkin) this.#closeCheckin('dismissed');
    const reason = this.#o.tasks.every((t) => this.#state.solved[t.id]) ? 'finished' : 'left';
    this.#log('session.end', { reason });
    this.stop();
    this.#set({ finished: true });
    return reason;
  }

  // --- Internals ---

  /** After waiting: is the session still going, on this task? */
  #stillOn(taskId: string): boolean {
    const state = this.#state;
    return !state.finished && this.#o.tasks[state.position]?.id === taskId;
  }

  #buffer(taskId: string): EditBuffer {
    let buffer = this.#buffers.get(taskId);
    if (!buffer) {
      buffer = new EditBuffer();
      this.#buffers.set(taskId, buffer);
    }
    return buffer;
  }

  #code(taskId: string): string {
    return this.#read(taskId) ?? this.initialCode(taskId);
  }

  #move(position: number, by?: string): void {
    this.#leaveTask();
    this.#closeHints('task_changed');
    this.#closePrompts('task_changed');
    this.#set({ position, problem: null });
    this.#saveWork();
    this.#opened(by);
  }

  #opened(by?: string): void {
    const task = this.task;
    if (!task) return;
    this.#log('task.open', {
      taskId: task.id,
      taskVersion: task.version,
      position: this.#state.position + 1,
      total: this.#o.tasks.length,
      ...(by !== undefined && { by }),
    });
    // In a group the server stores the code as it was when the group opened the task.
    if (!this.#o.group) this.#snapshot(task.id, 'open');
    this.#idle = new IdleTracker(this.#o.logger.now());
  }

  /** Before switching tasks or finishing: write pending edits and close an idle period. */
  #leaveTask(): void {
    const task = this.task;
    if (!task) return;
    this.#flushEdits();
    const idleMs = this.#idle.end(this.#o.logger.now());
    if (idleMs !== null) {
      this.#log('editor.idle', { taskId: task.id, state: 'end', idleMs: round3(idleMs) });
    }
  }

  #flushEdits(): void {
    let changed = false;
    for (const [taskId, buffer] of this.#buffers) {
      for (const group of buffer.take()) {
        this.#log('code.edit', { taskId, docVersion: group.docVersion, changes: group.changes });
        changed = true;
      }
    }
    if (changed) this.#saveWork();
  }

  #snapshot(taskId: string, reason: 'open' | 'interval' | 'run'): void {
    const docVersion = this.#buffer(taskId).version;
    this.#log('code.snapshot', { taskId, docVersion, reason, code: this.#code(taskId) });
    this.#snapshotVersion.set(taskId, docVersion);
  }

  #openCheckin(cue: CheckinCue): void {
    const id = newId();
    const shownAt = this.#o.logger.now();
    this.#log('checkin.shown', {
      checkinId: id,
      trigger: cue.trigger,
      reason: cue.reason,
      ...(this.task && { taskId: this.task.id }),
    });
    this.#scheduler.opened();
    this.#set({ checkin: { id, trigger: cue.trigger, reason: cue.reason, shownAt } });
  }

  #closeCheckin(outcome: 'answered' | 'dismissed' | 'expired', answer?: CheckinAnswer): void {
    const open = this.#state.checkin;
    if (!open) return;
    this.#log('checkin.response', {
      checkinId: open.id,
      outcome,
      ...(answer && { itemId: answer.itemId }),
      ...(answer?.valence !== undefined && { valence: answer.valence }),
      ...(answer?.arousal !== undefined && { arousal: answer.arousal }),
      rtMs: round3(Math.max(0, this.#o.logger.now() - open.shownAt)),
    });
    this.#scheduler.closed();
    this.#set({ checkin: null });
  }

  #closeHints(reason: 'task_changed' | 'session_end'): void {
    if (this.#state.hints.length === 0) return;
    for (const hint of this.#state.hints) this.#log('hint.closed', { hintId: hint.hintId, reason });
    this.#set({ hints: [] });
  }

  #closePrompt(triggerId: string, reason: 'acknowledged' | 'dismissed'): void {
    const prompt = this.#state.prompts.find((p) => p.triggerId === triggerId);
    if (!prompt) return;
    const waiting = this.#state.waitingRun?.triggerId === triggerId;
    this.#log('script.closed', {
      triggerId,
      reason,
      // For the member whose run waited: from the prompt to "Run now".
      ...(waiting &&
        reason === 'acknowledged' && {
          waitedMs: round3(Math.max(0, this.#o.logger.now() - prompt.shownAt)),
        }),
    });
    this.#set({
      prompts: this.#state.prompts.filter((p) => p.triggerId !== triggerId),
      ...(waiting && { waitingRun: null }),
    });
    this.#saveWork();
  }

  #closePrompts(reason: 'task_changed' | 'session_end'): void {
    if (this.#state.prompts.length === 0 && !this.#state.waitingRun) return;
    for (const p of this.#state.prompts)
      this.#log('script.closed', { triggerId: p.triggerId, reason });
    this.#set({ prompts: [], waitingRun: null });
  }

  #saveWork(): void {
    const tasks: Work['tasks'] = {};
    for (const task of this.#o.tasks) {
      tasks[task.id] = {
        code: this.#code(task.id),
        docVersion: this.#buffer(task.id).version,
        solved: this.#state.solved[task.id] ?? false,
      };
    }
    this.#o.store.save(this.#o.sessionId, {
      position: this.#state.position,
      tasks,
      hints: [...this.#state.hints],
      prompts: [...this.#state.prompts],
      seenPrompts: [...this.#seenPrompts],
    });
  }

  #log<T extends EventType>(type: T, payload: PayloadOf<T>): void {
    this.#o.logger.log(type, payload);
  }

  #set(patch: Partial<StudyState>): void {
    this.#state = { ...this.#state, ...patch };
    for (const listener of this.#listeners) listener();
  }
}
