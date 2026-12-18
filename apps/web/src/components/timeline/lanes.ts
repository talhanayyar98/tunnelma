/** What the timeline shows, worked out from a session's or a group's events. */
import type {
  GroupListItem,
  MemberLabel,
  PayloadOf,
  QuestionnaireWhen,
  ScriptKind,
  StoredEvent,
} from '@tunnelma/shared';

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
  /** apart: the member's live connection to the group was closed. */
  kind: 'hidden' | 'offline' | 'idle' | 'apart';
}

export const BAND_TEXT: Record<Band['kind'], string> = {
  hidden: 'tab hidden',
  offline: 'offline',
  idle: 'idle',
  apart: 'not connected to the group',
};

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
  /** Group work: the group forming, chat messages sent, collaboration prompts. */
  group: Marker[];
  /** State estimates, by state: struggling, not_struggling or unknown. */
  estimates: Marker[];
  bands: Band[];
}

const SCRIPT_NAME: Record<ScriptKind, string> = {
  role_swap: 'roles',
  explain_before_run: 'explain before run',
  turn_taking: 'turn-taking',
};

/** Marker kinds of hint ratings. */
const RATING = new Set(['helpful', 'not_helpful']);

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
  const group: Marker[] = [];
  const estimates: Marker[] = [];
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
        support.push({ t, kind: 'hint', label: hintLabel(e.payload) });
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
      case 'group.formed':
        group.push({ t, kind: 'open', label: `group ${e.payload.groupCode}` });
        break;
      case 'group.presence':
        if (e.payload.state === 'offline') begin('apart', t);
        else end('apart', t);
        break;
      case 'chat.message':
        group.push({ t, kind: 'chat', label: 'message' });
        break;
      case 'state.estimate':
        estimates.push({ t, kind: e.payload.state, label: estimateLabel(e.payload) });
        break;
      case 'script.trigger':
        group.push({
          t,
          kind: e.payload.outcome === 'delivered' ? 'delivered' : 'trigger',
          label: `${SCRIPT_NAME[e.payload.script]}: ${e.payload.outcome.replaceAll('_', ' ')}`,
        });
        break;
      default:
        break;
    }
  }
  for (const kind of ['hidden', 'offline', 'idle', 'apart'] as const) end(kind, durationMs);
  bands.sort((a, b) => a.start - b.start);
  return {
    durationMs,
    edits: Float64Array.from(edits),
    tasks,
    runs,
    checkins,
    support,
    group,
    estimates,
    bands,
  };
}

/** One row of the timeline. */
export interface Lane {
  id: string;
  label: string;
  count: number;
  markers?: Marker[];
  /** How the caption names this lane's last marker before the cursor. */
  what?: (m: Marker) => string;
  /** Times of edits, drawn as bars. */
  edits?: Float64Array;
  /** Shaded parts of this lane. */
  bands?: Band[];
  /** The lane shows its bands, labelled, in place of the timeline's shading. */
  bandsOnly?: boolean;
  /** A group member's lane, in their colour. */
  member?: MemberLabel;
}

export interface Lanes {
  durationMs: number;
  lanes: Lane[];
  /** Shaded behind every lane: when the page was hidden or offline. */
  shade: Band[];
}

const PAGE_BANDS = new Set<Band['kind']>(['hidden', 'offline']);

/** The lanes of one session's timeline. */
export function sessionLanes(data: TimelineData): Lanes {
  const shade = data.bands.filter((b) => PAGE_BANDS.has(b.kind));
  const lanes: Lane[] = [
    {
      id: 'tasks',
      label: 'Tasks',
      count: data.tasks.length,
      markers: data.tasks,
      what: (m) => `opened task ${m.label}`,
    },
    {
      id: 'edits',
      label: 'Typing',
      count: data.edits.length,
      edits: data.edits,
      bands: data.bands.filter((b) => b.kind === 'idle'),
    },
    {
      id: 'runs',
      label: 'Runs',
      count: data.runs.length,
      markers: data.runs,
      what: (m) => `run (${m.label})`,
    },
    {
      id: 'checkins',
      label: 'Self-reports',
      count: data.checkins.filter((m) => m.kind === 'shown' || m.kind === 'questionnaire').length,
      markers: data.checkins,
      what: (m) => (m.kind === 'questionnaire' ? m.label : `check-in ${m.kind}: ${m.label}`),
    },
    {
      id: 'support',
      label: 'Support',
      count: data.support.filter((m) => m.kind === 'delivered' || m.kind === 'trigger').length,
      markers: data.support,
      what: (m) => `support: ${m.label}`,
    },
  ];
  if (data.estimates.length > 0) {
    lanes.push({
      id: 'estimates',
      label: 'Estimates',
      count: data.estimates.length,
      markers: data.estimates,
      what: (m) => `estimate: ${m.label}`,
    });
  }
  if (data.group.length > 0) {
    lanes.push({
      id: 'group',
      label: 'Group',
      count: data.group.length,
      markers: data.group,
      bands: data.bands.filter((b) => b.kind === 'apart'),
      what: (m) => (m.kind === 'chat' ? 'sent a chat message' : m.label),
    });
  }
  lanes.push({ id: 'page', label: 'Page', count: shade.length, bands: shade, bandsOnly: true });
  return { durationMs: data.durationMs, lanes, shade };
}

const CHAT_LABEL_LENGTH = 40;

/**
 * Places a member's event on the group's clock, which starts when the group formed: each
 * member's clientMono counts from the start of their own session.
 */
export function groupTime(
  group: Pick<GroupListItem, 'formedAt' | 'members'>,
): (e: Pick<StoredEvent, 'participantId' | 'clientMono'>) => number {
  const formed = Date.parse(group.formedAt);
  const offset = new Map(
    group.members.map((m) => [m.participantId, Date.parse(m.startedAt) - formed]),
  );
  return (e) => Math.max(0, e.clientMono + (offset.get(e.participantId) ?? 0));
}

/**
 * The lanes of a group's timeline, which starts when the group formed: the tasks, chat, prompts
 * and support the group shared, then one lane per member with their typing, runs and the time
 * they were away. Each member's events are moved from their own session's clock onto the
 * group's. Members who withdrew have no events and no lane.
 */
export function groupLanes(group: GroupListItem, events: readonly StoredEvent[]): Lanes {
  const members = group.members.filter((m) => !m.withdrawn);
  const labelOf = new Map(members.map((m) => [m.participantId, m.label]));
  const timeOf = groupTime(group);
  const shifted = events
    .filter((e) => labelOf.has(e.participantId))
    .map((e) => ({ ...e, clientMono: timeOf(e) }));
  shifted.sort((a, b) => a.clientMono - b.clientMono);

  const tasks: Marker[] = [];
  const chat: Marker[] = [];
  const scripts: Marker[] = [];
  const support: Marker[] = [];
  const seen = new Set<string>();
  let position = 0;
  for (const e of shifted) {
    const t = e.clientMono;
    const label = labelOf.get(e.participantId) ?? '?';
    switch (e.type) {
      case 'task.open':
        // Every member logs the task the group moved to.
        if (e.payload.position !== position) {
          position = e.payload.position;
          tasks.push({
            t,
            kind: 'open',
            label: `${String(e.payload.position)}. ${e.payload.taskId}`,
          });
        }
        break;
      case 'chat.message': {
        const text = e.payload.text;
        chat.push({
          t,
          kind: 'chat',
          label: `${label}: ${text.length > CHAT_LABEL_LENGTH ? `${text.slice(0, CHAT_LABEL_LENGTH)}…` : text}`,
        });
        break;
      }
      // Triggers are stored in every member's session: one marker each.
      case 'script.trigger':
        if (seen.has(e.payload.triggerId)) break;
        seen.add(e.payload.triggerId);
        scripts.push({
          t,
          kind: e.payload.outcome === 'delivered' ? 'delivered' : 'trigger',
          label: `${SCRIPT_NAME[e.payload.script]}: ${e.payload.outcome.replaceAll('_', ' ')}`,
        });
        break;
      case 'support.trigger':
        if (seen.has(e.payload.triggerId)) break;
        seen.add(e.payload.triggerId);
        support.push({
          t,
          kind: e.payload.outcome === 'delivered' ? 'delivered' : 'trigger',
          label: `${e.payload.rule.replaceAll('_', ' ')}: ${e.payload.outcome.replaceAll('_', ' ')}`,
        });
        break;
      default:
        break;
    }
  }

  const ends = group.endedAt ? Date.parse(group.endedAt) - Date.parse(group.formedAt) : 0;
  const durationMs = Math.max(1_000, ends, shifted.at(-1)?.clientMono ?? 0);
  const lanes: Lane[] = [
    {
      id: 'tasks',
      label: 'Tasks',
      count: tasks.length,
      markers: tasks,
      what: (m) => `opened task ${m.label}`,
    },
    {
      id: 'chat',
      label: 'Chat',
      count: chat.length,
      markers: chat,
      what: (m) => `chat (${m.label})`,
    },
    {
      id: 'scripts',
      label: 'Prompts',
      count: scripts.length,
      markers: scripts,
      what: (m) => `prompt: ${m.label}`,
    },
  ];
  if (support.length > 0) {
    lanes.push({
      id: 'support',
      label: 'Support',
      count: support.length,
      markers: support,
      what: (m) => `support: ${m.label}`,
    });
  }
  for (const member of members) {
    const own = timelineOf(shifted.filter((e) => e.participantId === member.participantId));
    lanes.push({
      id: `member-${member.participantId}`,
      label: member.label,
      count: own.edits.length,
      edits: own.edits,
      markers: own.runs,
      bands: own.bands.filter((b) => b.kind !== 'idle' && b.start < durationMs),
      member: member.label,
      what: (m) => `${member.label} ran the code (${m.label})`,
    });
    // Check-ins and hint ratings are each member's own. Questionnaires belong to the session
    // page: most are answered before the group forms or after it ends.
    const reports = [
      ...own.checkins.filter((m) => m.kind !== 'questionnaire'),
      ...own.support.filter((m) => RATING.has(m.kind)),
    ].sort((a, b) => a.t - b.t);
    if (reports.length > 0) {
      lanes.push({
        id: `member-${member.participantId}-reports`,
        label: `${member.label} self-reports`,
        count: reports.length,
        markers: reports,
        member: member.label,
        what: (m) =>
          RATING.has(m.kind)
            ? `${member.label} rated a hint ${m.label}`
            : m.kind === 'shown'
              ? `${member.label} was asked to check in (${m.label})`
              : `${member.label}’s check-in ${m.kind}: ${m.label}`,
      });
    }
  }
  return { durationMs, lanes, shade: [] };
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
    case 'llm.call':
      return `attempt ${String(e.payload.attempt)}, ${e.payload.model}: ${e.payload.error ?? e.payload.check ?? 'no reply'} in ${String(Math.round(e.payload.latencyMs))} ms`;
    case 'state.estimate':
      return `${e.payload.model.id}: ${e.payload.state.replace('_', ' ')}${e.payload.probability === undefined ? '' : ` (${e.payload.probability.toFixed(2)})`}`;
    case 'signal.face':
      return `face in ${String(Math.round(e.payload.faceShare * 100))}% of ${String(e.payload.frames)} frames`;
    case 'signal.mouse':
      return `${String(Math.round(e.payload.travelPx))} px, ${String(e.payload.clicks)} clicks`;
  }
}

/** An estimate's marker: the state and its probability, or why there is none. */
function estimateLabel(estimate: PayloadOf<'state.estimate'>): string {
  if (estimate.state === 'unknown') return `unknown (${estimate.error ?? 'no answer'})`;
  const p = estimate.probability === undefined ? '' : ` (${estimate.probability.toFixed(2)})`;
  return `${estimate.state.replace('_', ' ')}${p}`;
}

/** A hint's marker: generated hints, and scripted ones given in their place, say so. */
function hintLabel(hint: PayloadOf<'hint.shown'>): string {
  const what = hint.kind === 'llm' ? 'generated hint' : 'hint';
  const why = hint.fallback
    ? ` in place of a generated one (${hint.fallback.replaceAll('_', ' ')})`
    : '';
  return `${what} ${String(hint.hintIndex)} shown${why}`;
}
