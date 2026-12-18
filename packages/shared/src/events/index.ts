import { z } from 'zod';

import { CheckinResponsePayload, CheckinShownPayload } from './checkin';
import {
  CodeEditPayload,
  CodeErrorPayload,
  CodeRunPayload,
  CodeSnapshotPayload,
  TestResultPayload,
} from './code';
import { ClockSyncPayload, PageStatePayload } from './context';
import { EditorFocusPayload, EditorIdlePayload } from './editor';
import { envelopeShape, storedShape } from './envelope';
import { StateEstimatePayload } from './estimate';
import {
  ChatMessagePayload,
  GroupFormedPayload,
  GroupPresencePayload,
  ScriptClosedPayload,
  ScriptShownPayload,
  ScriptTriggerPayload,
} from './group';
import { LlmCallPayload } from './llm';
import { SessionEndPayload, SessionStartPayload, TaskOpenPayload } from './session';
import { SignalFacePayload, SignalMousePayload } from './signal';
import {
  HintClosedPayload,
  HintRatedPayload,
  HintShownPayload,
  QuestionnaireResponsePayload,
  SupportTriggerPayload,
} from './support';

export * from './checkin';
export * from './code';
export * from './context';
export * from './editor';
export * from './envelope';
export * from './estimate';
export * from './group';
export * from './llm';
export * from './session';
export * from './signal';
export * from './support';

function event<T extends string, P extends z.ZodType>(type: T, payload: P, description: string) {
  return z
    .object({ ...envelopeShape, type: z.literal(type).describe('Event type.'), payload })
    .describe(description);
}

/** Every event type in schema 1.3.0. SERVER_EVENT_TYPES lists those only the server makes. */
export const ClientEvent = z.discriminatedUnion('type', [
  event('session.start', SessionStartPayload, 'The participant started a session.'),
  event('session.end', SessionEndPayload, 'The participant ended the session.'),
  event('task.open', TaskOpenPayload, 'A task was opened, or the participant switched tasks.'),
  event(
    'code.edit',
    CodeEditPayload,
    'The code changed. Grouped per second of typing. In group sessions the server makes it, in the session of the member who typed.',
  ),
  event(
    'code.snapshot',
    CodeSnapshotPayload,
    'The full code, every 30 s if changed and on every run. In group sessions the server makes the open and interval snapshots, in every member’s session.',
  ),
  event('code.run', CodeRunPayload, 'The participant ran the code; the run finished.'),
  event('code.error', CodeErrorPayload, 'A run ended with a Python error.'),
  event('test.result', TestResultPayload, 'The hidden tests ran after a run.'),
  event('editor.focus', EditorFocusPayload, 'The editor gained or lost focus.'),
  event('editor.idle', EditorIdlePayload, 'No editing for 30 s, or editing resumed after that.'),
  event('checkin.shown', CheckinShownPayload, 'A check-in card appeared, and why.'),
  event(
    'checkin.response',
    CheckinResponsePayload,
    'A check-in card was answered, dismissed or expired.',
  ),
  event(
    'page.state',
    PageStatePayload,
    'The tab was hidden or shown, lost focus, or went offline.',
  ),
  event('clock.sync', ClockSyncPayload, 'One round of clock synchronisation with the server.'),
  event(
    'support.trigger',
    SupportTriggerPayload,
    'A support rule fired, and what followed. Made by the server, in every condition; in groups, in each member’s session.',
  ),
  event('hint.shown', HintShownPayload, 'A hint appeared, with its "Why am I seeing this?" line.'),
  event('hint.rated', HintRatedPayload, 'The participant rated a hint.'),
  event('hint.closed', HintClosedPayload, 'A hint card closed.'),
  event(
    'questionnaire.response',
    QuestionnaireResponsePayload,
    'The participant sent a questionnaire. Stored by the server once it has checked the answers, so its clientTs and clientMono are server time.',
  ),
  event(
    'group.formed',
    GroupFormedPayload,
    'The member’s group formed and the tasks began. Made by the server.',
  ),
  event(
    'group.presence',
    GroupPresencePayload,
    'The member’s live connection to the group opened or closed. Made by the server.',
  ),
  event(
    'chat.message',
    ChatMessagePayload,
    'The member sent a chat message to the group. Stored by the server, so its clientTs and clientMono are server time.',
  ),
  event(
    'script.trigger',
    ScriptTriggerPayload,
    'A collaboration script fired, and what followed. Made by the server, in each member’s session.',
  ),
  event(
    'script.shown',
    ScriptShownPayload,
    'A collaboration prompt appeared, with its "Why am I seeing this?" line.',
  ),
  event('script.closed', ScriptClosedPayload, 'A collaboration prompt closed.'),
  event(
    'llm.call',
    LlmCallPayload,
    'One request to the language model while writing a generated hint. Made by the server; in groups, in each member’s session.',
  ),
  event(
    'state.estimate',
    StateEstimatePayload,
    'An estimate of the participant’s state by the study’s model. Made by the server; never shown to the participant.',
  ),
  event(
    'signal.face',
    SignalFacePayload,
    'Webcam features of one 5-second window, computed in the browser (lab mode, with consent). No images.',
  ),
  event(
    'signal.mouse',
    SignalMousePayload,
    'Mouse features of one 5-second window (lab mode, with consent).',
  ),
]);
export type ClientEvent = z.infer<typeof ClientEvent>;
export type EventType = ClientEvent['type'];
export type PayloadOf<T extends EventType> = Extract<ClientEvent, { type: T }>['payload'];

/** The schema of each event type, in the order above. */
export const EVENT_SCHEMAS = ClientEvent.options;
export const EVENT_TYPES = EVENT_SCHEMAS.map((schema) => schema.shape.type.value);

export function isEventType(type: string): type is EventType {
  return (EVENT_TYPES as string[]).includes(type);
}

/** Event types only the server makes; the API refuses them from browsers. */
export const SERVER_EVENT_TYPES: readonly EventType[] = [
  'support.trigger',
  'questionnaire.response',
  'group.formed',
  'group.presence',
  'chat.message',
  'script.trigger',
  'llm.call',
  'state.estimate',
];

export function isServerEventType(type: string): boolean {
  return (SERVER_EVENT_TYPES as readonly string[]).includes(type);
}

/** Biometric event types: rejected in course mode and without consent. */
export function isBiometricType(type: string): boolean {
  return type.startsWith('signal.');
}

/** Fields of an event as stored and exported: the browser's fields plus the server's. */
export const StoredEnvelope = z.object({ ...envelopeShape, ...storedShape });
export type StoredEvent = ClientEvent & z.infer<z.ZodObject<typeof storedShape>>;
