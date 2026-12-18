/**
 * Data quality per session, and the sessions running now. The measures themselves live in the
 * shared package, so the session page computes the same numbers from the events it shows.
 */
import type { LiveSession, QualityEvent, SessionQuality } from '@tunnelma/shared';
import { sessionQuality } from '@tunnelma/shared';

import type { AppContext } from '../context';
import type { StudyDoc } from '../db';
import { sessionSignals } from './sessions';

/** The fields of a stored event that the measures read. */
interface QualityDoc {
  sessionId: string;
  type: string;
  clientMono: number;
  clientTs: string;
  serverTs: Date;
  /** Missing on events stored before schema 1.1.0, which all came from browsers. */
  source?: 'client' | 'server';
  pageLoadId?: string;
  seq?: number;
  clockOffsetMs?: number;
  payload?: {
    state?: string;
    estimateMs?: number;
    outcome?: string;
    windowMs?: number;
    frames?: number;
    faceShare?: number;
  };
}

const FIELDS = {
  _id: 0,
  sessionId: 1,
  type: 1,
  clientMono: 1,
  clientTs: 1,
  serverTs: 1,
  source: 1,
  pageLoadId: 1,
  seq: 1,
  clockOffsetMs: 1,
  'payload.state': 1,
  'payload.estimateMs': 1,
  'payload.outcome': 1,
  'payload.windowMs': 1,
  'payload.frames': 1,
  'payload.faceShare': 1,
};

function toQualityEvent(doc: QualityDoc): QualityEvent {
  return {
    type: doc.type,
    clientMono: doc.clientMono,
    clientMs: Date.parse(doc.clientTs),
    serverMs: doc.serverTs.getTime(),
    source: doc.source ?? 'client',
    pageLoadId: doc.pageLoadId,
    seq: doc.seq,
    clockOffsetMs: doc.clockOffsetMs,
    state:
      doc.type === 'page.state' || doc.type === 'group.presence' ? doc.payload?.state : undefined,
    estimateMs: doc.type === 'clock.sync' ? doc.payload?.estimateMs : undefined,
    outcome: doc.type === 'checkin.response' ? doc.payload?.outcome : undefined,
    windowMs: doc.type.startsWith('signal.') ? doc.payload?.windowMs : undefined,
    frames: doc.type === 'signal.face' ? doc.payload?.frames : undefined,
    faceShare: doc.type === 'signal.face' ? doc.payload?.faceShare : undefined,
  };
}

/**
 * The quality of every session of a study, newest first, leaving out participants who withdrew.
 * Events are read with one cursor, session by session, so only one session is held at a time.
 */
export async function studyQuality(
  ctx: AppContext,
  study: Pick<StudyDoc, '_id' | 'mode' | 'signals'>,
): Promise<SessionQuality[]> {
  const participants = await ctx.c.participants
    .find({ studyId: study._id }, { projection: { code: 1, withdrawnAt: 1 } })
    .toArray();
  const withdrawn = participants.filter((p) => p.withdrawnAt).map((p) => p._id);
  const codeOf = new Map(participants.map((p) => [p._id, p.code]));
  const [sessions, consents] = await Promise.all([
    ctx.c.sessions
      .find({ studyId: study._id, participantId: { $nin: withdrawn } })
      .sort({ startedAt: -1 })
      .toArray(),
    ctx.c.consents
      .find(
        { studyId: study._id },
        { projection: { participantId: 1, choices: 1, withdrawnAt: 1 }, sort: { givenAt: 1 } },
      )
      .toArray(),
  ]);
  const consentWithdrawn = new Set(
    consents.filter((c) => c.withdrawnAt).map((c) => c.participantId),
  );
  // The latest consent of each participant says which signals their sessions record.
  const choicesOf = new Map(consents.map((c) => [c.participantId, c.choices]));
  const eventsOf = new Map<string, QualityEvent[]>(sessions.map((s) => [s._id, []]));
  const cursor = ctx.c.events
    .find<QualityDoc>(
      { studyId: study._id, participantId: { $nin: withdrawn } },
      { projection: FIELDS },
    )
    .sort({ sessionId: 1, clientMono: 1 });
  for await (const doc of cursor) eventsOf.get(doc.sessionId)?.push(toQualityEvent(doc));

  return sessions.map((s) =>
    sessionQuality(
      {
        sessionId: s._id,
        participantCode: codeOf.get(s.participantId) ?? '?',
        index: s.index,
        attempt: s.attempt,
        status: s.status,
        rejectedEvents: s.rejectedEvents,
        consentWithdrawn: consentWithdrawn.has(s.participantId),
        groupState: s.groupState,
        signals: sessionSignals(study, choicesOf.get(s.participantId) ?? null),
      },
      eventsOf.get(s._id) ?? [],
    ),
  );
}

/**
 * Sessions running now, with how many events each sent in the last minute, and for group work
 * whether each is waiting for its group or in one.
 */
export async function liveSessions(
  ctx: AppContext,
  study: Pick<StudyDoc, '_id'>,
): Promise<LiveSession[]> {
  const now = ctx.now();
  const sessions = await ctx.c.sessions
    .find({ studyId: study._id, status: 'active' })
    .sort({ startedAt: 1 })
    .toArray();
  if (sessions.length === 0) return [];
  const groupIds = [...new Set(sessions.flatMap((s) => (s.groupId ? [s.groupId] : [])))];
  const [participants, recent, groups] = await Promise.all([
    ctx.c.participants
      .find(
        { _id: { $in: sessions.map((s) => s.participantId) } },
        { projection: { code: 1, withdrawnAt: 1 } },
      )
      .toArray(),
    ctx.c.events
      .aggregate<{ _id: string; n: number }>([
        {
          $match: {
            studyId: study._id,
            sessionId: { $in: sessions.map((s) => s._id) },
            serverTs: { $gt: new Date(now.getTime() - 60_000) },
          },
        },
        { $group: { _id: '$sessionId', n: { $sum: 1 } } },
      ])
      .toArray(),
    ctx.c.groups.find({ _id: { $in: groupIds } }, { projection: { code: 1 } }).toArray(),
  ]);
  const codeOf = new Map(groups.map((g) => [g._id, g.code]));
  const byId = new Map(participants.map((p) => [p._id, p]));
  const counts = new Map(recent.map((r) => [r._id, r.n]));
  return sessions.flatMap((s) => {
    const p = byId.get(s.participantId);
    if (!p || p.withdrawnAt) return [];
    return [
      {
        sessionId: s._id,
        participantCode: p.code,
        index: s.index,
        attempt: s.attempt,
        startedAt: s.startedAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        eventsLastMinute: counts.get(s._id) ?? 0,
        groupState: s.groupState,
        groupCode: s.groupId ? (codeOf.get(s.groupId) ?? null) : null,
      },
    ];
  });
}
