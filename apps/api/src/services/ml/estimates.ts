/**
 * State estimates (plan §4, decision 7). In studies that turn estimation on, the support poll asks
 * the study's model about each whole session minute once: the features of the task on screen at
 * the minute's start, from the events before it. The browser sends its events before it polls, so
 * they are all stored by then. The estimate is stored as a `state.estimate` event at the minute's
 * start, with the features sent; when the ML service does not answer, the state is `unknown` and
 * the error is kept. Participants never see estimates; only the `estimated_state` rule reads them.
 *
 * In a group, each member gets their own estimate, from the group's work and their own check-ins
 * and visibility (features.ts). Group conditions cannot use the estimate rule, so these are only
 * logged.
 */
import { createHash } from 'node:crypto';

import type { PayloadOf } from '@tunnelma/shared';
import { ClientEvent, idFromBytes, SCHEMA_VERSION } from '@tunnelma/shared';

import type { AppContext } from '../../context';
import type { SessionDoc, StudyDoc } from '../../db';
import { isDuplicateKey } from '../../db';
import { toEventDoc } from '../../db/mappers';
import { MlError } from './client';
import type { FeatureEvent, FeatureEventType } from './features';
import {
  courseFeatures,
  FEATURE_EVENT_TYPES,
  minuteOf,
  withGroupWork,
  WORK_EVENT_TYPES,
} from './features';

const MINUTE_MS = 60_000;

const digest = (text: string): Uint8Array => createHash('sha256').update(text).digest();

/** Id of a session minute's estimate: the same for every poll in that minute, so it is made once. */
export function estimateId(session: Pick<SessionDoc, '_id' | 'startedAt'>, minute: number): string {
  return idFromBytes(
    session.startedAt.getTime() + minute * MINUTE_MS,
    digest(`${session._id}:estimate:${String(minute)}`),
  );
}

const FIELDS = {
  _id: 0,
  type: 1,
  clientMono: 1,
  'payload.taskId': 1,
  'payload.runId': 1,
  'payload.status': 1,
  'payload.passed': 1,
  'payload.total': 1,
  'payload.state': 1,
  'payload.checkinId': 1,
  'payload.outcome': 1,
  'payload.itemId': 1,
};

/** A session's events of some types before a session time. */
function eventsBefore(
  ctx: AppContext,
  sessionId: string,
  types: readonly FeatureEventType[],
  before: number,
): Promise<FeatureEvent[]> {
  return ctx.c.events
    .find<FeatureEvent>(
      { sessionId, type: { $in: [...types] }, clientMono: { $lt: before } },
      { projection: FIELDS },
    )
    .toArray();
}

export interface EstimateInput {
  study: Pick<StudyDoc, 'mode' | 'estimation'>;
  /** The participant's own session. */
  session: SessionDoc;
  /** In a group, every member's session; otherwise the session alone. */
  members: readonly SessionDoc[];
  /** The participant's session time now. */
  sessionMs: number;
  /** The task on screen now. */
  taskId: string;
}

export interface StoredEstimate {
  type: 'state.estimate';
  /** The participant's session time the estimate describes: the start of its minute. */
  clientMono: number;
  payload: PayloadOf<'state.estimate'>;
}

/**
 * Makes this minute's estimate, unless the study does not estimate, the minute has one, or the
 * task on screen opened within it. Returns the estimate it stored.
 */
export async function estimateMinute(
  ctx: AppContext,
  input: EstimateInput,
): Promise<StoredEstimate | null> {
  const { study, session } = input;
  if (!study.estimation) return null;
  const minute = minuteOf(input.sessionMs);
  if (minute < 1) return null;
  const at = minute * MINUTE_MS;
  const id = estimateId(session, minute);
  if (await ctx.c.events.findOne({ _id: id }, { projection: { _id: 1 } })) return null;

  const base = session.startedAt.getTime();
  const [own, others] = await Promise.all([
    eventsBefore(ctx, session._id, FEATURE_EVENT_TYPES, at),
    Promise.all(
      input.members
        .filter((m) => m._id !== session._id)
        .map(async (m) => {
          const startedLaterMs = m.startedAt.getTime() - base;
          const events = await eventsBefore(ctx, m._id, WORK_EVENT_TYPES, at - startedLaterMs);
          return { events, startedLaterMs };
        }),
    ),
  ]);
  const found = courseFeatures(withGroupWork(own, others), at);
  // Nothing to estimate yet: the task on screen opened within this minute.
  if (found?.taskId !== input.taskId) return null;

  const { model } = study.estimation;
  const started = performance.now();
  const latencyMs = (): number => Math.round((performance.now() - started) * 10) / 10;
  let payload: PayloadOf<'state.estimate'>;
  try {
    const estimate = await ctx.ml.estimate({
      model,
      mode: study.mode,
      features: found.features,
    });
    payload = {
      estimateId: id,
      taskId: found.taskId,
      model: estimate.model,
      state: estimate.state,
      probability: estimate.probability,
      features: found.features,
      latencyMs: latencyMs(),
    };
  } catch (error) {
    if (!(error instanceof MlError)) throw error;
    payload = {
      estimateId: id,
      taskId: found.taskId,
      model: { id: model },
      state: 'unknown',
      features: found.features,
      latencyMs: latencyMs(),
      error: `${error.code}: ${error.message}`.slice(0, 500),
    };
  }

  const now = ctx.now();
  const event = ClientEvent.parse({
    eventId: id,
    schemaVersion: SCHEMA_VERSION,
    studyId: session.studyId,
    sessionId: session._id,
    participantId: session.participantId,
    ...(session.groupId && { groupId: session.groupId }),
    // The participant's time at the minute's start, as far as the server can tell.
    clientTs: new Date(now.getTime() - Math.max(0, input.sessionMs - at)).toISOString(),
    clientMono: at,
    type: 'state.estimate',
    payload,
  });
  try {
    await ctx.c.events.insertOne(toEventDoc(event, now, session.synthetic, 'server'));
  } catch (error) {
    // Another poll in the same minute stored it first.
    if (isDuplicateKey(error)) return null;
    throw error;
  }
  return { type: 'state.estimate', clientMono: at, payload };
}
