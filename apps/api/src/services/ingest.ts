import type { ClientEvent, EventBatchResponse, EventResult } from '@tunnelma/shared';
import {
  ClientEvent as ClientEventSchema,
  isBiometricType,
  isEventType,
  isServerEventType,
} from '@tunnelma/shared';
import type { WriteError } from 'mongodb';
import { MongoBulkWriteError } from 'mongodb';

import type { AppContext } from '../context';
import type { ConsentDoc, ParticipantDoc, SessionDoc, StudyDoc } from '../db';
import { toEventDoc } from '../db/mappers';

/** What the server knows about the sender, used to judge each event. */
export interface Sender {
  participant: ParticipantDoc;
  study: Pick<StudyDoc, 'mode'>;
  consent: Pick<ConsentDoc, 'choices'> | null;
  sessions: Map<string, Pick<SessionDoc, 'groupId' | 'groupState'>>;
}

export type Verdict = { event: ClientEvent } | { result: EventResult };

const SIGNAL_CHOICE: Record<string, 'mouse' | 'face' | undefined> = {
  'signal.mouse': 'mouse',
  'signal.face': 'face',
};

/**
 * Decides whether one event may be stored. Biometric events are checked before anything else:
 * in course mode they are refused whatever they contain.
 */
export function judge(raw: unknown, sender: Sender): Verdict {
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null;
  const eventId = typeof record?.eventId === 'string' ? record.eventId : undefined;
  const reject = (reason: EventResult['reason'], details?: string): Verdict => ({
    result: {
      ...(eventId !== undefined && { eventId }),
      status: 'rejected',
      ...(reason !== undefined && { reason }),
      ...(details !== undefined && { details }),
    },
  });
  if (!record) return reject('invalid', 'Not an object.');

  const type = typeof record.type === 'string' ? record.type : '';
  if (isBiometricType(type)) {
    if (sender.study.mode === 'course') {
      return reject('biometric_not_allowed', 'Biometric events are not accepted in course mode.');
    }
    const choice = SIGNAL_CHOICE[type];
    if (!choice || sender.consent?.choices[choice] !== true) {
      return reject('no_consent', 'The participant has not agreed to this signal.');
    }
  }
  if (!isEventType(type)) return reject('unknown_type', `Unknown event type: ${type || '(none)'}.`);
  if (isServerEventType(type))
    return reject('server_only', `Only the server makes ${type} events.`);

  const parsed = ClientEventSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return reject('invalid', issue ? `${issue.path.join('.')}: ${issue.message}` : undefined);
  }
  const event = parsed.data;
  const session = sender.sessions.get(event.sessionId);
  if (
    !session ||
    event.participantId !== sender.participant._id ||
    event.studyId !== sender.participant.studyId ||
    // Events from the waiting room, made before the group formed, carry no group.
    (event.groupId !== undefined && event.groupId !== session.groupId)
  ) {
    return reject('wrong_session', 'The event does not belong to this participant’s sessions.');
  }
  if (event.type === 'code.edit' && session.groupState === 'grouped') {
    return reject('server_only', 'In group sessions the server records the edits.');
  }
  return { event };
}

/** Judges a batch, stores the accepted events and reports on every event in order. */
export async function ingest(
  ctx: AppContext,
  participant: ParticipantDoc,
  raws: unknown[],
): Promise<EventBatchResponse> {
  const [study, consent, sessions] = await Promise.all([
    ctx.c.studies.findOne({ _id: participant.studyId }, { projection: { mode: 1 } }),
    ctx.c.consents.findOne({ participantId: participant._id }, { sort: { givenAt: -1 } }),
    ctx.c.sessions
      .find({ participantId: participant._id }, { projection: { groupId: 1, groupState: 1 } })
      .toArray(),
  ]);
  if (!study) throw new Error(`Participant ${participant._id} has no study.`);
  const sender: Sender = {
    participant,
    study,
    consent,
    sessions: new Map(sessions.map((s) => [s._id, s])),
  };

  const now = ctx.now();
  const results: EventResult[] = [];
  const accepted: { index: number; event: ClientEvent }[] = [];
  // Refused events per session of this participant, for the data-quality view.
  const refused = new Map<string, number>();
  for (const raw of raws) {
    const verdict = judge(raw, sender);
    if ('event' in verdict) {
      accepted.push({ index: results.length, event: verdict.event });
      results.push({ eventId: verdict.event.eventId, status: 'accepted' });
    } else {
      results.push(verdict.result);
      const sessionId = (raw as { sessionId?: unknown } | null)?.sessionId;
      if (typeof sessionId === 'string' && sender.sessions.has(sessionId)) {
        refused.set(sessionId, (refused.get(sessionId) ?? 0) + 1);
      }
    }
  }
  if (refused.size > 0) {
    await ctx.c.sessions.bulkWrite(
      [...refused].map(([id, n]) => ({
        updateOne: { filter: { _id: id }, update: { $inc: { rejectedEvents: n } } },
      })),
    );
  }

  if (accepted.length > 0) {
    const docs = accepted.map(({ event }) => toEventDoc(event, now));
    try {
      await ctx.c.events.insertMany(docs, { ordered: false });
    } catch (error) {
      if (!(error instanceof MongoBulkWriteError)) throw error;
      const writeErrors: WriteError[] = [error.writeErrors as WriteError | WriteError[]].flat();
      for (const writeError of writeErrors) {
        const item = accepted[writeError.index];
        if (writeError.code !== 11000 || !item) throw error;
        // Already stored: a retry after a lost response, or the same event twice in a batch.
        results[item.index] = { eventId: item.event.eventId, status: 'duplicate' };
      }
    }
    const touched = [...new Set(accepted.map(({ event }) => event.sessionId))];
    await ctx.c.sessions.updateMany({ _id: { $in: touched } }, { $set: { lastSeenAt: now } });
  }

  const count = (status: EventResult['status']) =>
    results.filter((r) => r.status === status).length;
  return {
    results,
    accepted: count('accepted'),
    duplicates: count('duplicate'),
    rejected: count('rejected'),
  };
}
