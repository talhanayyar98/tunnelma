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
import { SessionEndPayload, SessionStartPayload, TaskOpenPayload } from './session';

export * from './checkin';
export * from './code';
export * from './context';
export * from './editor';
export * from './envelope';
export * from './session';

function event<T extends string, P extends z.ZodType>(type: T, payload: P, description: string) {
  return z
    .object({ ...envelopeShape, type: z.literal(type).describe('Event type.'), payload })
    .describe(description);
}

/** Every event type in schema 1.0.0, as sent by the browser. */
export const ClientEvent = z.discriminatedUnion('type', [
  event('session.start', SessionStartPayload, 'The participant started a session.'),
  event('session.end', SessionEndPayload, 'The participant ended the session.'),
  event('task.open', TaskOpenPayload, 'A task was opened, or the participant switched tasks.'),
  event('code.edit', CodeEditPayload, 'The code changed. Grouped per second of typing.'),
  event(
    'code.snapshot',
    CodeSnapshotPayload,
    'The full code, every 30 s if changed and on every run.',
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

/** Biometric event types: rejected in course mode and without consent. */
export function isBiometricType(type: string): boolean {
  return type.startsWith('signal.');
}

/** Fields of an event as stored and exported: the browser's fields plus the server's. */
export const StoredEnvelope = z.object({ ...envelopeShape, ...storedShape });
export type StoredEvent = ClientEvent & z.infer<z.ZodObject<typeof storedShape>>;
