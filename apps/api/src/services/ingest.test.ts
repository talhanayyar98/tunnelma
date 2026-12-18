import { newId } from '@tunnelma/shared';
import { sampleEvent } from '@tunnelma/shared/testing';
import { describe, expect, it } from 'vitest';

import type { ParticipantDoc } from '../db';
import type { Sender } from './ingest';
import { judge } from './ingest';

const studyId = newId();
const sessionId = newId();
const participant = { _id: newId(), studyId } as ParticipantDoc;
const ids = { studyId, sessionId, participantId: participant._id };

function sender(overrides: Partial<Sender> = {}): Sender {
  return {
    participant,
    study: { mode: 'course' },
    consent: { choices: {} },
    sessions: new Map([[sessionId, { groupId: null, groupState: null }]]),
    ...overrides,
  };
}

const reason = (verdict: ReturnType<typeof judge>) =>
  'result' in verdict ? verdict.result.reason : 'accepted';

describe('judge', () => {
  it('accepts a valid event for one of the participant’s sessions', () => {
    expect(reason(judge(sampleEvent('code.run', ids), sender()))).toBe('accepted');
  });

  it('refuses events only the server makes', () => {
    expect(reason(judge(sampleEvent('support.trigger', ids), sender()))).toBe('server_only');
    expect(reason(judge(sampleEvent('hint.shown', ids), sender()))).toBe('accepted');
  });

  it('rejects non-objects, invalid events and unknown types', () => {
    expect(reason(judge('hello', sender()))).toBe('invalid');
    const bad = { ...sampleEvent('code.run', ids), clientMono: -5 };
    const verdict = judge(bad, sender());
    expect(reason(verdict)).toBe('invalid');
    expect('result' in verdict && verdict.result.details).toContain('clientMono');
    expect(reason(judge({ ...sampleEvent('page.state', ids), type: 'page.zoom' }, sender()))).toBe(
      'unknown_type',
    );
  });

  it('keeps the event id in rejections, so the browser can drop the event', () => {
    const event = { ...sampleEvent('page.state', ids), payload: {} };
    const verdict = judge(event, sender());
    expect('result' in verdict && verdict.result.eventId).toBe(event.eventId);
  });

  it('rejects events for another participant, study or session', () => {
    const other = newId();
    for (const wrong of [{ participantId: other }, { studyId: other }, { sessionId: other }]) {
      expect(reason(judge({ ...sampleEvent('page.state', ids), ...wrong }, sender()))).toBe(
        'wrong_session',
      );
    }
    const grouped = { ...sampleEvent('page.state', ids), groupId: newId() };
    expect(reason(judge(grouped, sender()))).toBe('wrong_session');
  });

  describe('in a group session', () => {
    const groupId = newId();
    const inGroup = (): Sender =>
      sender({ sessions: new Map([[sessionId, { groupId, groupState: 'grouped' }]]) });

    it('accepts events of the group, and those from the waiting room without a group', () => {
      const event = { ...sampleEvent('code.run', ids), groupId };
      expect(reason(judge(event, inGroup()))).toBe('accepted');
      expect(reason(judge(sampleEvent('page.state', ids), inGroup()))).toBe('accepted');
      const other = { ...sampleEvent('code.run', ids), groupId: newId() };
      expect(reason(judge(other, inGroup()))).toBe('wrong_session');
    });

    it('refuses code.edit from the browser: the server records the shared code', () => {
      const edit = { ...sampleEvent('code.edit', ids), groupId };
      expect(reason(judge(edit, inGroup()))).toBe('server_only');
      const alone = sender({
        sessions: new Map([[sessionId, { groupId: null, groupState: 'alone' }]]),
      });
      expect(reason(judge(sampleEvent('code.edit', ids), alone))).toBe('accepted');
    });
  });

  describe('biometric events', () => {
    const face = { ...sampleEvent('page.state', ids), type: 'signal.face', payload: {} };

    it('are refused in course mode, whatever they contain', () => {
      expect(reason(judge(face, sender()))).toBe('biometric_not_allowed');
      expect(reason(judge({ type: 'signal.mouse' }, sender()))).toBe('biometric_not_allowed');
    });

    it('are refused in lab mode without consent to that signal', () => {
      const lab = sender({ study: { mode: 'lab' }, consent: { choices: { mouse: true } } });
      expect(reason(judge(face, lab))).toBe('no_consent');
      expect(reason(judge(face, sender({ study: { mode: 'lab' }, consent: null })))).toBe(
        'no_consent',
      );
    });

    it('are checked like other events in lab mode with consent', () => {
      const lab = sender({ study: { mode: 'lab' }, consent: { choices: { face: true } } });
      expect(reason(judge(face, lab))).toBe('invalid');
      expect(judge(sampleEvent('signal.face', ids), lab)).toHaveProperty('event');
    });
  });
});
