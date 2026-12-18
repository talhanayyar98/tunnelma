/** Data quality in words, and the session page's measures from the events it shows. */
import type {
  QualityEvent,
  QualityFlag,
  SessionListItem,
  SessionQuality,
  StoredEvent,
} from '@tunnelma/shared';
import { QUALITY_LIMITS, sessionQuality } from '@tunnelma/shared';

const minutes = (ms: number): string => `${String(ms / 60_000)} min`;

export const FLAG_LABEL: Record<QualityFlag, { label: string; text: string }> = {
  events_lost: {
    label: 'Events lost',
    text: `Fewer than ${String(QUALITY_LIMITS.minCoverage * 100)} % of the numbered events arrived.`,
  },
  events_rejected: { label: 'Events refused', text: 'The server refused some events.' },
  long_silence: {
    label: 'Long silence',
    text: `No events for over ${minutes(QUALITY_LIMITS.maxSilenceMs)} while the page was visible and online.`,
  },
  unstable_clock: {
    label: 'Unstable clock',
    text: `Clock offsets disagreed by more than ${String(QUALITY_LIMITS.maxClockSpreadMs)} ms.`,
  },
  late_uploads: {
    label: 'Late uploads',
    text: `Some events reached the server over ${minutes(QUALITY_LIMITS.maxUploadDelayMs)} after they happened.`,
  },
  no_clock_sync: { label: 'No clock sync', text: 'The browser never synchronised its clock.' },
  consent_withdrawn: { label: 'Consent withdrawn', text: 'The participant withdrew consent.' },
  started_alone: {
    label: 'Started alone',
    text: 'A group condition, but no group formed within the wait limit: the participant worked alone.',
  },
  signals_missing: {
    label: 'Signals missing',
    text: `A lab signal the participant agreed to covers less than ${String(QUALITY_LIMITS.minSignalCoverage * 100)} % of the time with the tasks on screen, for example because the camera did not start.`,
  },
};

export function qualityEventOf(e: StoredEvent): QualityEvent {
  return {
    type: e.type,
    clientMono: e.clientMono,
    clientMs: Date.parse(e.clientTs),
    serverMs: Date.parse(e.serverTs),
    source: e.source,
    pageLoadId: e.pageLoadId,
    seq: e.seq,
    clockOffsetMs: e.clockOffsetMs,
    state: e.type === 'page.state' || e.type === 'group.presence' ? e.payload.state : undefined,
    estimateMs: e.type === 'clock.sync' ? e.payload.estimateMs : undefined,
    outcome: e.type === 'checkin.response' ? e.payload.outcome : undefined,
    windowMs:
      e.type === 'signal.face' || e.type === 'signal.mouse' ? e.payload.windowMs : undefined,
    frames: e.type === 'signal.face' ? e.payload.frames : undefined,
    faceShare: e.type === 'signal.face' ? e.payload.faceShare : undefined,
  };
}

/** The session page's quality: the same measures as the study's quality tab. */
export function qualityOf(
  session: SessionListItem,
  events: readonly StoredEvent[],
): SessionQuality {
  return sessionQuality(
    {
      sessionId: session.id,
      participantCode: session.participantCode,
      index: session.index,
      attempt: session.attempt,
      status: session.status,
      rejectedEvents: session.rejectedEvents,
      consentWithdrawn: false,
      groupState: session.groupState,
    },
    events.map(qualityEventOf),
  );
}

/** A share as a percentage, such as "99.5 %"; a dash if unknown. */
export function percent(share: number | null): string {
  if (share === null) return '–';
  const value = share * 100;
  return `${value === 100 || value === 0 ? String(value) : value.toFixed(1)} %`;
}
