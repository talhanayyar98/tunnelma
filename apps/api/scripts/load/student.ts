/**
 * One student in the load test. They join with the study code and work through sessions the
 * seed script's simulator worked out in advance, in real time; a student who finishes a session
 * before the class ends starts the next, as a fast student gets another worksheet. In each, the
 * events go to `POST /api/events` in batches every 2 s, the support poll runs every 5 s, and the
 * hints it brings are shown, rated and closed, as in the browser.
 *
 * A pair member waits in the waiting room on the live connection until the group forms. Then
 * one member types: their keystrokes go into the shared document, one at a time, with a cursor
 * update each, and their runs ask the server first. The other member sends a cursor now and then,
 * chats, and logs their own check-ins and page events. Both end when the typing member ends.
 */
import { setTimeout as delay } from 'node:timers/promises';

import type {
  EventBatchResponse,
  HintShownPayload,
  JoinInfo,
  JoinResponse,
  LivePrompt,
  LiveServerMessage,
  PayloadOf,
  SharedRun,
  StartSessionResponse,
  SupportPollResponse,
} from '@tunnelma/shared';
import {
  BATCH_INTERVAL_MS,
  BATCH_MAX_EVENTS,
  newId,
  SCHEMA_VERSION,
  shouldReconnect,
} from '@tunnelma/shared';

import type { Random } from '../seed/random';
import type { SimResult, Timed } from '../seed/simulate';
import { estimateOffset } from '../seed/simulate';
import type { Client } from './client';
import { HttpError } from './client';
import type { Ledger } from './ledger';
import { LiveClient, liveUrl } from './live';
import type { Metrics } from './metrics';

export const SUPPORT_POLL_MS = 5_000;
const LIVE_ANSWER_TIMEOUT_MS = 10_000;
const CHAT_LINES = [
  'Shall we try a loop here?',
  'I think the test wants a return value.',
  'Looks right to me, run it?',
  'Try printing the result first.',
  'What does the error say?',
  'Nice, that one passed.',
];

export interface StudentPlan {
  /** For the log, such as S014 or P007. */
  name: string;
  kind: 'solo' | 'pair';
  joinCode: string;
  /** When the student arrives, in ms after the class starts. */
  arriveMs: number;
  /** The sessions the student works through, one after another. */
  sims: SimResult[];
}

/** Who the student is, once joined. */
interface Identity {
  token: string;
  participantId: string;
  studyId: string;
}

export interface Shared {
  client: Client;
  metrics: Metrics;
  ledger: Ledger;
  baseUrl: string;
  random: Random;
  /** performance.now() when the class ends: everyone still working leaves then. */
  endsAt: number;
  /** Share of batches sent a second time, as after a lost answer. */
  resendShare: number;
  log: (line: string) => void;
}

type Role = 'solo' | 'typist' | 'partner';
type Envelope = Record<string, unknown> & { eventId: string; type: string };
type Ending = 'finished' | 'left';
type RunAnswer = { kind: 'allowed'; docVersion: number } | { kind: 'prompt'; prompt: LivePrompt };

const CLIENT = {
  browser: 'Chrome 142',
  os: 'Windows',
  viewportWidth: 1440,
  viewportHeight: 900,
  timezoneOffsetMin: -120,
  language: 'en',
};

const sleep = (ms: number): Promise<void> => delay(Math.max(0, ms));

/** Wall-clock time with sub-millisecond precision, as the browser's clock sync uses. */
const wallNow = (): number => performance.timeOrigin + performance.now();

export class Student {
  readonly #p: StudentPlan;
  readonly #s: Shared;

  constructor(plan: StudentPlan, shared: Shared) {
    this.#p = plan;
    this.#s = shared;
  }

  /** Plays the student from arriving to leaving. Never throws: problems are counted. */
  async run(classStart: number): Promise<void> {
    const { metrics, random, endsAt } = this.#s;
    try {
      if (!(await waitUntil(classStart + this.#p.arriveMs, endsAt))) return;
      const identity = await this.#join();
      metrics.count('students who joined');
      for (const [k, sim] of this.#p.sims.entries()) {
        // Between sessions: the thank-you page, then the next session's start.
        if (
          k > 0 &&
          !(await waitUntil(performance.now() + random.between(10_000, 30_000), endsAt))
        ) {
          return;
        }
        const outcome = await new Session(identity, this.#p, sim, this.#s).run();
        if (outcome !== 'ended') return;
      }
    } catch (error) {
      metrics.count('students who stopped on an error');
      this.#s.log(`${this.#p.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async #join(): Promise<Identity> {
    const { client, metrics } = this.#s;
    const code = this.#p.joinCode;
    const info = await retrying(metrics, 'join page', () =>
      client.json<JoinInfo>(`/api/join/${code}`),
    );
    // As a student who presses Join again: if only the answer was lost, they join twice.
    const joined = await retrying(metrics, 'join', () =>
      client.json<JoinResponse>('/api/participants', {
        body: { joinCode: code, consentVersion: info.consent.version, choices: {} },
      }),
    );
    return { token: joined.token, participantId: joined.participantId, studyId: joined.studyId };
  }
}

/**
 * Runs `request` again after the errors a student would try again after (no answer, a timeout,
 * 408, 425, 429 and 5xx), up to six times with growing waits, about a minute in all.
 */
async function retrying<T>(metrics: Metrics, what: string, request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await request();
    } catch (error) {
      const again =
        !(error instanceof HttpError) ||
        error.status >= 500 ||
        [408, 425, 429].includes(error.status);
      if (!again || attempt >= 6) throw error;
      metrics.count(`retried: ${what}`);
      await sleep(Math.min(30_000, 1_000 * 2 ** attempt));
    }
  }
}

/** Waits until `t` (a performance.now() time); false if the class ends first. */
async function waitUntil(t: number, endsAt: number): Promise<boolean> {
  await sleep(Math.min(t, endsAt) - performance.now());
  return t < endsAt;
}

/** One session of a student, from its start to its end. */
class Session {
  readonly #p: StudentPlan;
  readonly #sim: SimResult;
  readonly #s: Shared;
  #role: Role;
  readonly #token: string;
  readonly #participantId: string;
  readonly #studyId: string;
  #sessionId = '';
  #groupId: string | undefined;
  #start: StartSessionResponse | null = null;
  /** performance.now() when the session started: clientMono counts from here. */
  #t0 = 0;
  #pageLoadId = newId();
  #seq = 0;
  #readings: { offsetMs: number; rttMs: number }[] = [];
  #offsetMs: number | undefined;
  #taskId = '';
  #visible = true;
  /** The tasks are on screen: not in the waiting room. */
  #onTasks: boolean;
  #ended = false;
  /** Set when the replay should stop early: the class ended, or the typing member finished. */
  #stop: Ending | null = null;
  #sessionEndLogged = false;

  // Uploads
  readonly #queue: Envelope[] = [];
  #chain: Promise<void> = Promise.resolve();
  #failures = 0;
  #retryAt = 0;
  #refused = false;
  #timers: ReturnType<typeof setInterval>[] = [];
  #polling: Promise<void> | null = null;
  #pollStopped = false;
  readonly #openHints = new Set<string>();

  // Group work
  #live: LiveClient | null = null;
  #liveAttempt = 0;
  #formed: 'group' | 'alone' | null = null;
  #chatting = false;
  #pointing = false;
  #typistId = '';
  #position = 0;
  readonly #asks = new Map<string, (answer: RunAnswer) => void>();
  readonly #seenPrompts = new Set<string>();

  constructor(identity: Identity, plan: StudentPlan, sim: SimResult, shared: Shared) {
    this.#p = plan;
    this.#sim = sim;
    this.#s = shared;
    this.#token = identity.token;
    this.#participantId = identity.participantId;
    this.#studyId = identity.studyId;
    this.#role = plan.kind === 'solo' ? 'solo' : 'partner';
    this.#onTasks = plan.kind === 'solo';
  }

  /**
   * Plays the session. `ended`: it ended, and the student may start the next. `closed`: the tab
   * closed. `cut`: the class ended first.
   */
  async run(): Promise<'ended' | 'closed' | 'cut'> {
    const { metrics } = this.#s;
    try {
      await this.#startSession();
      metrics.count('sessions started');
      this.#timers.push(
        setInterval(() => {
          if (this.#queue.length > 0) void this.#flush();
        }, BATCH_INTERVAL_MS),
        setInterval(() => {
          this.#poll();
        }, SUPPORT_POLL_MS),
      );
      const outcome = this.#p.kind === 'solo' ? await this.#solo() : await this.#pair();
      if (outcome === 'closed') {
        // The tab closed: the browser sends what it has, and the server ends the session later.
        metrics.count('sessions left by closing the tab');
        this.#ended = true;
        await this.#finalFlush();
        return 'closed';
      }
      await this.#end(outcome);
      return this.#stop === 'left' ? 'cut' : 'ended';
    } finally {
      for (const timer of this.#timers) clearInterval(timer);
      this.#live?.close();
      this.#live = null;
    }
  }

  async #startSession(): Promise<void> {
    // A second try resumes the session if the first started it.
    const start = await retrying(this.#s.metrics, 'session start', () =>
      this.#s.client.json<StartSessionResponse>('/api/sessions', {
        body: { client: CLIENT },
        token: this.#token,
      }),
    );
    if (!this.#start) this.#t0 = performance.now();
    this.#start = start;
    this.#sessionId = start.session.id;
  }

  // --- Solo work ---

  async #solo(): Promise<Ending | 'closed'> {
    const sim = this.#sim;
    const loads = sim.loads.slice(1);
    for (const [i, event] of sim.events.entries()) {
      if (!(await this.#until(this.#t0 + event.at))) return this.#stop ?? 'left';
      while (loads.length > 0 && (loads[0] ?? Infinity) <= event.at) {
        loads.shift();
        await this.#reload();
      }
      const result = await this.#play(event, sim.events, i);
      if (result) return result;
    }
    return sim.ending === 'timeout' ? 'closed' : 'left';
  }

  /** A page reload: a new page load id, and the session is started again (and resumed). */
  async #reload(): Promise<void> {
    this.#pageLoadId = newId();
    this.#seq = 0;
    await this.#startSession();
    this.#s.metrics.count('page reloads');
  }

  // --- Group work ---

  async #pair(): Promise<Ending | 'closed'> {
    const events = this.#sim.events;
    const first = events.findIndex((e) => e.type === 'task.open');
    const waiting = events.slice(0, first);
    const work = events.slice(first);

    await this.#connect();
    for (const [i, event] of waiting.entries()) {
      if (!(await this.#until(this.#t0 + event.at))) return this.#stop ?? 'left';
      await this.#play(event, waiting, i);
    }
    const waitedFrom = performance.now();
    if (!(await this.#until(Infinity, () => this.#formed !== null))) return this.#stop ?? 'left';
    this.#s.metrics.time('waiting room until the group formed', performance.now() - waitedFrom);
    if (this.#formed === 'alone') {
      this.#role = 'solo';
      this.#live?.close();
      this.#live = null;
      this.#s.metrics.count('pair members who worked alone');
    }

    const shift = performance.now() - this.#t0 - (work[0]?.at ?? 0);
    for (const [i, event] of work.entries()) {
      if (!(await this.#until(this.#t0 + shift + event.at))) return this.#stop ?? 'left';
      const result = await this.#play(event, work, i);
      if (result) return result;
    }
    // The other member's timeline ran out first: they stay until the typing member finishes.
    if (this.#role === 'partner') await this.#until(Infinity);
    return this.#stop ?? 'left';
  }

  async #connect(): Promise<void> {
    const live = new LiveClient({
      url: liveUrl(this.#s.baseUrl),
      token: this.#token,
      sessionId: this.#sessionId,
      participantId: this.#participantId,
      metrics: this.#s.metrics,
      onMessage: (message) => {
        this.#message(message);
      },
      onClose: (code) => {
        if (this.#live !== live || this.#ended) return;
        if (!shouldReconnect(code)) {
          this.#s.metrics.count(`live closed by the server (${String(code)})`);
          return;
        }
        this.#s.metrics.count('live reconnects');
        const base = Math.min(10_000, 500 * 2 ** Math.min(this.#liveAttempt, 5));
        this.#liveAttempt += 1;
        setTimeout(
          () => {
            if (this.#live === live && !this.#ended) void live.connect().catch(() => undefined);
          },
          base * (1 + this.#s.random.next() / 2),
        );
      },
    });
    this.#live = live;
    // If it fails, the close that follows tries again, as the browser does.
    await live.connect().catch(() => undefined);
  }

  #message(message: LiveServerMessage): void {
    const { random } = this.#s;
    this.#liveAttempt = 0;
    switch (message.type) {
      case 'group': {
        const { group } = message;
        this.#groupId = group.id;
        this.#typistId = group.members[0]?.participantId ?? '';
        if (this.#role !== 'solo') {
          this.#role = this.#typistId === this.#participantId ? 'typist' : 'partner';
        }
        this.#position = group.position;
        this.#formed ??= 'group';
        this.#onTasks = true;
        if (!this.#chatting) {
          this.#chatting = true;
          this.#chatLater();
        }
        if (this.#role === 'partner' && !this.#pointing) {
          this.#pointing = true;
          this.#cursorLater();
        }
        return;
      }
      case 'alone':
        this.#formed ??= 'alone';
        this.#onTasks = true;
        return;
      case 'members': {
        const typist = message.members.find((m) => m.participantId === this.#typistId);
        if (this.#role === 'partner' && typist?.finished) this.#stop ??= 'finished';
        return;
      }
      case 'task': {
        this.#position = message.position;
        if (this.#role !== 'partner') return;
        const task = this.#start?.tasks[message.position];
        if (!task) return;
        this.#openTask(task.id);
        this.#log('task.open', {
          taskId: task.id,
          taskVersion: task.version,
          position: message.position + 1,
          total: this.#start?.tasks.length ?? 1,
          by: message.by,
        });
        return;
      }
      case 'run.allowed': {
        this.#asks.get(message.runId)?.({ kind: 'allowed', docVersion: message.docVersion });
        return;
      }
      case 'prompt': {
        const { prompt } = message;
        const ask = prompt.runId === null ? undefined : this.#asks.get(prompt.runId);
        if (ask && prompt.by === this.#participantId) {
          ask({ kind: 'prompt', prompt });
          return;
        }
        if (this.#seenPrompts.has(prompt.triggerId)) return;
        this.#seenPrompts.add(prompt.triggerId);
        this.#log('script.shown', {
          triggerId: prompt.triggerId,
          script: prompt.script,
          text: prompt.text,
          why: prompt.why,
        });
        setTimeout(
          () => {
            if (!this.#ended) {
              this.#log('script.closed', { triggerId: prompt.triggerId, reason: 'acknowledged' });
            }
          },
          random.between(2_000, 8_000),
        );
        return;
      }
      default:
        return;
    }
  }

  /** A chat line every few minutes while the group works. */
  #chatLater(): void {
    const { random } = this.#s;
    setTimeout(
      () => {
        if (this.#ended || this.#role === 'solo') return;
        const sent = this.#live?.send({
          type: 'chat.send',
          messageId: newId(),
          taskId: this.#taskId || (this.#start?.tasks[0]?.id ?? ''),
          text: random.pick(CHAT_LINES),
        });
        if (sent) this.#s.metrics.count('chat lines sent');
        this.#chatLater();
      },
      random.between(60_000, 240_000),
    );
  }

  /** The member who does not type moves their cursor now and then. */
  #cursorLater(): void {
    const { random } = this.#s;
    setTimeout(
      () => {
        if (this.#ended || this.#role !== 'partner' || !this.#live) return;
        const taskId = this.#taskId || (this.#start?.tasks[0]?.id ?? '');
        const length = this.#live.text(taskId).length;
        this.#live.cursor(taskId, Math.floor(random.next() * (length + 1)));
        this.#cursorLater();
      },
      random.between(5_000, 20_000),
    );
  }

  // --- Playing one simulated event ---

  /** Plays the event at `i`; returns how the session ended if it did. */
  async #play(event: Timed, events: Timed[], i: number): Promise<Ending | null> {
    const role = this.#role;
    const metrics = this.#s.metrics;
    switch (event.type) {
      case 'clock.sync':
        await this.#clockSync(event.payload.readings.length);
        return null;
      case 'session.start':
        this.#log('session.start', {
          sessionIndex: this.#start?.session.index ?? 1,
          taskIds: (this.#start?.tasks ?? []).map((t) => t.id),
        });
        return null;
      case 'task.open': {
        if (role === 'partner') return null;
        const task = this.#start?.tasks.find((t) => t.id === event.payload.taskId);
        const position = event.payload.position;
        const grouped = role === 'typist';
        if (grouped && position - 1 !== this.#position) {
          this.#live?.send({ type: 'task.goto', position: position - 1 });
          this.#position = position - 1;
        }
        this.#openTask(event.payload.taskId);
        this.#log('task.open', {
          ...event.payload,
          taskVersion: task?.version ?? event.payload.taskVersion,
          ...(grouped && position > 1 && { by: this.#participantId }),
        });
        return null;
      }
      case 'code.edit':
        if (role === 'solo') this.#log(event.type, event.payload);
        else if (role === 'typist') await this.#type(event.payload);
        return null;
      case 'code.snapshot':
        if (role === 'solo') this.#log(event.type, event.payload);
        else if (role === 'typist' && event.payload.reason === 'run') {
          await this.#groupRun(event.payload, events, i);
        }
        return null;
      case 'code.run':
        if (role === 'solo') {
          metrics.count('runs');
          this.#log(event.type, event.payload);
        }
        return null;
      case 'code.error':
      case 'test.result':
        if (role === 'solo') this.#log(event.type, event.payload);
        return null;
      case 'page.state':
        if (event.payload.state === 'hidden' || event.payload.state === 'pagehide') {
          this.#visible = false;
        }
        if (event.payload.state === 'visible') this.#visible = true;
        this.#log(event.type, event.payload);
        return null;
      case 'session.end':
        if (role === 'partner') return null;
        this.#log('session.end', event.payload);
        this.#sessionEndLogged = true;
        return event.payload.reason === 'finished' ? 'finished' : 'left';
      default:
        // The member who does not type follows the group's task, not their own timeline's.
        if (role === 'partner' && 'taskId' in event.payload && this.#taskId) {
          this.#log(event.type, { ...event.payload, taskId: this.#taskId });
        } else {
          this.#log(event.type, event.payload);
        }
        return null;
    }
  }

  #openTask(taskId: string): void {
    if (taskId === this.#taskId) return;
    this.#closeHints('task_changed');
    this.#taskId = taskId;
  }

  /** Types the edit's changes into the shared document, a character at a time. */
  async #type(edit: PayloadOf<'code.edit'>): Promise<void> {
    const live = this.#live;
    if (!live) return;
    const text = live.text(edit.taskId);
    for (const change of edit.changes) {
      let at = Math.min(change.offset, text.length);
      const deleted = Math.min(change.deleted, text.length - at);
      if (deleted > 0) {
        text.delete(at, deleted);
        live.cursor(edit.taskId, at);
      }
      const chars = Array.from(change.inserted);
      const gap = chars.length > 1 ? Math.min(150, 900 / chars.length) : 0;
      for (const [k, char] of chars.entries()) {
        at = Math.min(at, text.length);
        text.insert(at, char);
        at += char.length;
        live.cursor(edit.taskId, at);
        if (k < chars.length - 1) await sleep(gap);
      }
      this.#s.metrics.count('keystrokes into shared code', chars.length + (deleted > 0 ? 1 : 0));
    }
  }

  /** A run in a group: the server allows it (perhaps after a prompt), then the result is shared. */
  async #groupRun(snapshot: PayloadOf<'code.snapshot'>, events: Timed[], i: number): Promise<void> {
    const { metrics, random } = this.#s;
    const runEvent = events.slice(i + 1).find((e) => e.type === 'code.run');
    if (runEvent?.type !== 'code.run') return;
    const simRunId = runEvent.payload.runId;
    const related = events
      .slice(i + 1)
      .filter(
        (e) =>
          (e.type === 'code.run' || e.type === 'code.error' || e.type === 'test.result') &&
          e.payload.runId === simRunId,
      );
    const runId = newId();
    const taskId = snapshot.taskId;
    let answer = await this.#ask(runId, taskId, false);
    if (answer?.kind === 'prompt') {
      const { prompt } = answer;
      this.#seenPrompts.add(prompt.triggerId);
      this.#log('script.shown', {
        triggerId: prompt.triggerId,
        script: prompt.script,
        text: prompt.text,
        why: prompt.why,
      });
      const waitedMs = random.between(4_000, 12_000);
      await sleep(waitedMs);
      this.#log('script.closed', {
        triggerId: prompt.triggerId,
        reason: 'acknowledged',
        waitedMs: Math.round(waitedMs),
      });
      metrics.count('group runs after an explain prompt');
      answer = await this.#ask(runId, taskId, true);
    }
    if (answer?.kind !== 'allowed') {
      metrics.count('group runs without an answer');
      return;
    }
    const docVersion = answer.docVersion;
    const code = this.#live?.text(taskId).toJSON() ?? '';
    this.#log('code.snapshot', { taskId, docVersion, reason: 'run', code });
    let run: PayloadOf<'code.run'> | undefined;
    let error: PayloadOf<'code.error'> | undefined;
    let tests: PayloadOf<'test.result'> | undefined;
    for (const e of related) {
      if (e.type === 'code.run') {
        run = { ...e.payload, runId, docVersion };
        this.#log('code.run', run);
      } else if (e.type === 'code.error') {
        error = { ...e.payload, runId };
        this.#log('code.error', error);
      } else if (e.type === 'test.result') {
        tests = { ...e.payload, runId };
        this.#log('test.result', tests);
      }
    }
    if (!run) return;
    metrics.count('runs');
    const shared: SharedRun = {
      runId,
      taskId,
      status: run.status,
      durationMs: run.durationMs,
      stdout: run.stdout,
      stderr: run.stderr,
      error: error
        ? { type: error.errorType, message: error.message, line: error.line ?? null }
        : null,
      tests: tests?.tests ?? [],
    };
    this.#live?.send({ type: 'run.result', run: shared });
  }

  #ask(runId: string, taskId: string, confirmed: boolean): Promise<RunAnswer | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.#asks.delete(runId);
        resolve(null);
      }, LIVE_ANSWER_TIMEOUT_MS);
      this.#asks.set(runId, (answer) => {
        clearTimeout(timer);
        this.#asks.delete(runId);
        resolve(answer);
      });
      if (!this.#live?.send({ type: 'run.request', runId, taskId, confirmed })) {
        clearTimeout(timer);
        this.#asks.delete(runId);
        resolve(null);
      }
    });
  }

  // --- Events, uploads and the support poll ---

  #log(type: string, payload: unknown): void {
    if (this.#ended || this.#refused) return;
    this.#seq += 1;
    const event: Envelope = {
      eventId: newId(),
      schemaVersion: SCHEMA_VERSION,
      studyId: this.#studyId,
      sessionId: this.#sessionId,
      participantId: this.#participantId,
      ...(this.#groupId !== undefined && { groupId: this.#groupId }),
      clientTs: new Date().toISOString(),
      clientMono: Math.round((performance.now() - this.#t0) * 1000) / 1000,
      pageLoadId: this.#pageLoadId,
      seq: this.#seq,
      ...(this.#offsetMs !== undefined && { clockOffsetMs: this.#offsetMs }),
      type,
      payload,
    };
    this.#s.ledger.log(event.eventId, { at: Date.now(), type, studyId: this.#studyId });
    this.#queue.push(event);
    if (this.#queue.length >= BATCH_MAX_EVENTS) void this.#flush();
  }

  /** Sends what is queued, after any sending already under way. */
  #flush(): Promise<void> {
    this.#chain = this.#chain.then(() => this.#drain(false)).catch(() => undefined);
    return this.#chain;
  }

  async #drain(final: boolean): Promise<void> {
    const { client, ledger, random, resendShare } = this.#s;
    while (this.#queue.length > 0 && !this.#refused) {
      if (!final && (this.#offline() || Date.now() < this.#retryAt)) return;
      const batch = this.#queue.slice(0, BATCH_MAX_EVENTS);
      const sentAt = Date.now();
      try {
        const answer = await client.json<EventBatchResponse>('/api/events', {
          body: { events: batch },
          token: this.#token,
        });
        ledger.answer(answer.results, false, sentAt);
        this.#queue.splice(0, batch.length);
        this.#failures = 0;
        if (random.chance(resendShare)) {
          const again = await client.json<EventBatchResponse>('/api/events', {
            body: { events: batch },
            token: this.#token,
          });
          ledger.answer(again.results, true, sentAt);
        }
      } catch (error) {
        if (error instanceof HttpError && [401, 403, 410].includes(error.status)) {
          this.#refused = true;
          this.#s.metrics.count('students whose uploads were refused');
          return;
        }
        this.#failures += 1;
        this.#retryAt = Date.now() + Math.min(30_000, 1_000 * 2 ** this.#failures);
        if (final) await sleep(Math.min(5_000, 500 * 2 ** this.#failures));
        if (final && this.#failures > 8) return;
        if (!final) return;
      }
    }
  }

  /** At the end, everything still queued is sent, retrying through errors. */
  async #finalFlush(): Promise<void> {
    await this.#chain;
    this.#chain = this.#drain(true);
    await this.#chain;
    if (this.#queue.length > 0) this.#s.metrics.count('events never sent', this.#queue.length);
  }

  #offline(): boolean {
    const t = performance.now() - this.#t0;
    return this.#role === 'solo' && this.#sim.offline.some((o) => t >= o.from && t < o.to);
  }

  #poll(): void {
    if (this.#polling || this.#pollStopped || this.#ended || !this.#visible || this.#offline()) {
      return;
    }
    // Pair members ask once their group works on the tasks; until then they are waiting.
    if (!this.#onTasks) return;
    this.#polling = this.#pollOnce().finally(() => {
      this.#polling = null;
    });
  }

  async #pollOnce(): Promise<void> {
    try {
      await this.#flush();
      const answer = await this.#s.client.json<SupportPollResponse>(
        `/api/sessions/${this.#sessionId}/support`,
        { body: { sessionMs: performance.now() - this.#t0 }, token: this.#token },
      );
      for (const hint of answer.hints) this.#hint(hint);
    } catch (error) {
      if (error instanceof HttpError && [401, 404, 409, 410].includes(error.status)) {
        this.#pollStopped = true;
      }
    }
  }

  /** A hint appears; it is read, often rated, and closed. */
  #hint(hint: HintShownPayload): void {
    const { random, metrics } = this.#s;
    if (this.#openHints.has(hint.hintId)) return;
    this.#openHints.add(hint.hintId);
    metrics.count('hints shown');
    this.#log('hint.shown', hint);
    const readMs = random.between(4_000, 15_000);
    setTimeout(() => {
      if (!this.#openHints.has(hint.hintId)) return;
      if (random.chance(0.6)) {
        this.#log('hint.rated', {
          hintId: hint.hintId,
          rating: random.chance(0.7) ? 'helpful' : 'not_helpful',
        });
      }
      setTimeout(
        () => {
          if (!this.#openHints.delete(hint.hintId)) return;
          this.#log('hint.closed', { hintId: hint.hintId, reason: 'dismissed' });
        },
        random.between(2_000, 10_000),
      );
    }, readMs);
  }

  #closeHints(reason: 'task_changed' | 'session_end'): void {
    for (const hintId of this.#openHints) this.#log('hint.closed', { hintId, reason });
    this.#openHints.clear();
  }

  async #clockSync(rounds: number): Promise<void> {
    const readings: { offsetMs: number; rttMs: number }[] = [];
    for (let k = 0; k < rounds; k += 1) {
      const sent = wallNow();
      try {
        const { serverTime } = await this.#s.client.json<{ serverTime: number }>('/api/time');
        const back = wallNow();
        readings.push({
          offsetMs: Math.round((serverTime - (sent + back) / 2) * 1000) / 1000,
          rttMs: Math.round((back - sent) * 1000) / 1000,
        });
      } catch {
        // A reading that failed is left out, as in the browser.
      }
    }
    if (readings.length === 0) return;
    this.#readings = [...this.#readings, ...readings].slice(-32);
    const estimateMs = estimateOffset(this.#readings);
    this.#offsetMs = estimateMs;
    this.#log('clock.sync', { readings, estimateMs });
  }

  // --- Ending ---

  async #end(reason: Ending): Promise<void> {
    if (this.#stop === 'left' && reason === 'left') {
      this.#s.metrics.count('sessions cut at the end of class');
    }
    this.#closeHints('session_end');
    if (!this.#sessionEndLogged) this.#log('session.end', { reason });
    this.#sessionEndLogged = true;
    // Nothing more is logged: what is queued now is all there is to send. A poll under way
    // finishes first, as the browser's does before the session ends.
    this.#ended = true;
    await this.#polling;
    await this.#finalFlush();
    this.#live?.close();
    this.#live = null;
    try {
      await retrying(this.#s.metrics, 'session end', () =>
        this.#s.client.json(`/api/sessions/${this.#sessionId}/end`, {
          body: { reason },
          token: this.#token,
        }),
      );
    } catch (error) {
      // Already ended: by an earlier try whose answer was lost, or by the server.
      if (!(error instanceof HttpError && error.status === 409)) throw error;
      this.#s.metrics.count('sessions already ended when ending');
    }
    this.#s.metrics.count(`sessions ended: ${reason}`);
  }

  /**
   * Waits until `t` (a performance.now() time), or until `done` says so. Returns false instead
   * if the class ends first, or the replay should stop (`#stop`); it checks every second.
   */
  async #until(t: number, done?: () => boolean): Promise<boolean> {
    for (;;) {
      if (this.#stop !== null) return false;
      const now = performance.now();
      if (now >= this.#s.endsAt) {
        this.#stop = 'left';
        return false;
      }
      if (now >= t || done?.()) return true;
      await sleep(Math.min(1_000, t - now, this.#s.endsAt - now));
    }
  }
}
