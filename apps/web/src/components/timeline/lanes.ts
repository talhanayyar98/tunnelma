/** What the timeline shows, worked out from a session's events. */
import type { PayloadOf, QuestionnaireWhen, StoredEvent } from '@tunnelma/shared';

const QUESTIONNAIRE_WHEN: Record<QuestionnaireWhen, string> = {
  pre: 'pre-session questionnaire',
  post: 'post-session questionnaire',
  end: 'end-of-study questionnaire',
};

export interface Marker {
  t: number;
  /**
   * For colour: passed, failed, error, timeout; shown, answered, dismissed, expired; open;
   * delivered, trigger (logged or held back by a limit), hint, helpful, not_helpful; questionnaire.
   */
  kind: string;
  label: string;
}

export interface Band {
  start: number;
  end: number;
  kind: 'hidden' | 'offline' | 'idle';
}

export interface TimelineData {
  durationMs: number;
  /** Times of code.edit events: each is about one second of typing. */
  edits: Float64Array;
  tasks: Marker[];
  runs: Marker[];
  /** Check-ins and questionnaires: what the participant reported. */
  checkins: Marker[];
  /** Support triggers, hints shown and their ratings. */
  support: Marker[];
  bands: Band[];
}

const HIDDEN = new Set(['hidden', 'pagehide', 'freeze']);
const SHOWN = new Set(['visible', 'pageshow', 'resume']);

export function timelineOf(input: readonly StoredEvent[]): TimelineData {
  const events = [...input].sort((a, b) => a.clientMono - b.clientMono);
  const durationMs = Math.max(1_000, events.at(-1)?.clientMono ?? 0);
  const tests = new Map<string, PayloadOf<'test.result'>>();
  for (const e of events) if (e.type === 'test.result') tests.set(e.payload.runId, e.payload);

  const edits: number[] = [];
  const tasks: Marker[] = [];
  const runs: Marker[] = [];
  const checkins: Marker[] = [];
  const support: Marker[] = [];
  const bands: Band[] = [];
  const open = new Map<Band['kind'], number>();
  const begin = (kind: Band['kind'], t: number): void => {
    if (!open.has(kind)) open.set(kind, t);
  };
  const end = (kind: Band['kind'], t: number): void => {
    const start = open.get(kind);
    if (start === undefined) return;
    if (t > start) bands.push({ start, end: t, kind });
    open.delete(kind);
  };

  for (const e of events) {
    const t = e.clientMono;
    switch (e.type) {
      case 'session.start':
      case 'task.open':
        // Sent on every page load, so the page is back.
        end('hidden', t);
        end('offline', t);
        if (e.type === 'task.open') {
          tasks.push({
            t,
            kind: 'open',
            label: `${String(e.payload.position)}. ${e.payload.taskId}`,
          });
        }
        break;
      case 'code.edit':
        edits.push(t);
        break;
      case 'code.run': {
        const result = tests.get(e.payload.runId);
        if (e.payload.status !== 'ok') {
          runs.push({ t, kind: e.payload.status, label: e.payload.status });
        } else if (result && result.total > 0 && result.passed === result.total) {
          runs.push({ t, kind: 'passed', label: 'passed' });
        } else {
          const label = result ? `${String(result.passed)}/${String(result.total)}` : 'ran';
          runs.push({ t, kind: 'failed', label });
        }
        break;
      }
      case 'checkin.shown':
        checkins.push({ t, kind: 'shown', label: e.payload.trigger.replaceAll('_', ' ') });
        break;
      case 'checkin.response':
        checkins.push({ t, kind: e.payload.outcome, label: e.payload.itemId ?? e.payload.outcome });
        break;
      case 'questionnaire.response':
        checkins.push({ t, kind: 'questionnaire', label: QUESTIONNAIRE_WHEN[e.payload.when] });
        break;
      case 'support.trigger':
        support.push({
          t,
          kind: e.payload.outcome === 'delivered' ? 'delivered' : 'trigger',
          label: `${e.payload.rule.replaceAll('_', ' ')}: ${e.payload.outcome.replaceAll('_', ' ')}`,
        });
        break;
      case 'hint.shown':
        support.push({ t, kind: 'hint', label: `hint ${String(e.payload.hintIndex)} shown` });
        break;
      case 'hint.rated':
        support.push({ t, kind: e.payload.rating, label: e.payload.rating.replace('_', ' ') });
        break;
      case 'editor.idle':
        if (e.payload.state === 'start') begin('idle', Math.max(0, t - e.payload.idleMs));
        else end('idle', t);
        break;
      case 'page.state':
        if (HIDDEN.has(e.payload.state)) begin('hidden', t);
        else if (SHOWN.has(e.payload.state)) end('hidden', t);
        else if (e.payload.state === 'offline') begin('offline', t);
        else if (e.payload.state === 'online') end('offline', t);
        break;
      default:
        break;
    }
  }
  for (const kind of ['hidden', 'offline', 'idle'] as const) end(kind, durationMs);
  bands.sort((a, b) => a.start - b.start);
  return { durationMs, edits: Float64Array.from(edits), tasks, runs, checkins, support, bands };
}

/** A short description of an event for the event list. */
export function summarize(e: StoredEvent): string {
  switch (e.type) {
    case 'session.start':
      return `session ${String(e.payload.sessionIndex)}, ${String(e.payload.taskIds.length)} tasks`;
    case 'session.end':
      return e.payload.reason;
    case 'task.open':
      return `${e.payload.taskId} (${String(e.payload.position)} of ${String(e.payload.total)})`;
    case 'code.edit':
      return `${e.payload.taskId}: ${String(e.payload.changes.length)} changes, version ${String(e.payload.docVersion)}`;
    case 'code.snapshot':
      return `${e.payload.taskId}: ${e.payload.reason}, ${String(e.payload.code.length)} characters`;
    case 'code.run':
      return `${e.payload.taskId}: ${e.payload.status} in ${String(Math.round(e.payload.durationMs))} ms`;
    case 'code.error':
      return `${e.payload.errorType}${e.payload.line ? ` on line ${String(e.payload.line)}` : ''}: ${e.payload.message}`;
    case 'test.result':
      return `${String(e.payload.passed)} of ${String(e.payload.total)} tests passed`;
    case 'editor.focus':
      return e.payload.focused ? 'focused' : 'left the editor';
    case 'editor.idle':
      return `${e.payload.state} (${String(Math.round(e.payload.idleMs / 1000))} s)`;
    case 'checkin.shown':
      return `${e.payload.trigger}: ${e.payload.reason}`;
    case 'checkin.response':
      return `${e.payload.outcome}${e.payload.itemId ? `: ${e.payload.itemId}` : ''} after ${String(Math.round(e.payload.rtMs))} ms`;
    case 'page.state':
      return e.payload.state;
    case 'clock.sync':
      return `offset ${e.payload.estimateMs.toFixed(1)} ms from ${String(e.payload.readings.length)} readings`;
    case 'support.trigger':
      return `${e.payload.rule.replaceAll('_', ' ')}: ${e.payload.outcome.replaceAll('_', ' ')} (${e.payload.reason})`;
    case 'hint.shown':
      return `${e.payload.kind} hint ${String(e.payload.hintIndex)}: ${e.payload.text}`;
    case 'hint.rated':
      return e.payload.rating.replace('_', ' ');
    case 'hint.closed':
      return e.payload.reason.replace('_', ' ');
    case 'questionnaire.response':
      return `${QUESTIONNAIRE_WHEN[e.payload.when]}, version ${String(e.payload.version)}: ${String(e.payload.answers.length)} answers`;
    case 'group.formed':
      return `group ${e.payload.groupCode} formed with ${String(e.payload.members.length)} members after ${String(Math.round(e.payload.waitedMs / 1000))} s`;
    case 'group.presence':
      return e.payload.state;
    case 'chat.message':
      return e.payload.text;
    case 'script.trigger':
      return `${e.payload.script.replaceAll('_', ' ')}: ${e.payload.outcome.replaceAll('_', ' ')} (${e.payload.reason})`;
    case 'script.shown':
      return e.payload.text;
    case 'script.closed':
      return e.payload.reason.replace('_', ' ');
  }
}
