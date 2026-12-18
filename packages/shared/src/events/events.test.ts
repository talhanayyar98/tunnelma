import { describe, expect, it } from 'vitest';

import { sampleEvent } from '../testing';
import { ClientEvent, EVENT_TYPES, isBiometricType, isEventType } from './index';

describe('ClientEvent', () => {
  it.each(EVENT_TYPES)('accepts a valid %s event', (type) => {
    const result = ClientEvent.safeParse(sampleEvent(type));
    expect(result.error).toBeUndefined();
  });

  it('has the 29 types of schema 1.3.0', () => {
    expect(EVENT_TYPES).toHaveLength(29);
    expect(new Set(EVENT_TYPES).size).toBe(29);
  });

  it('rejects image data in a face window', () => {
    const face = sampleEvent('signal.face');
    const bad = { ...face, payload: { ...face.payload, blendshapes: { frame: 'data:image/png' } } };
    expect(ClientEvent.safeParse(bad).success).toBe(false);
  });

  it('rejects an unknown type', () => {
    const event = { ...sampleEvent('page.state'), type: 'page.scroll' };
    expect(ClientEvent.safeParse(event).success).toBe(false);
  });

  it('rejects a payload that belongs to another type', () => {
    const event = { ...sampleEvent('page.state'), payload: { focused: true, taskId: 'py-x' } };
    expect(ClientEvent.safeParse(event).success).toBe(false);
  });

  it('rejects ids that are not UUIDv7', () => {
    const event = { ...sampleEvent('page.state'), eventId: '4b1e2c9a-6f0d-4d7e-8a1b-2c3d4e5f6a7b' };
    expect(ClientEvent.safeParse(event).success).toBe(false);
  });

  it('rejects local times and negative clientMono', () => {
    const base = sampleEvent('page.state');
    expect(ClientEvent.safeParse({ ...base, clientTs: '2026-12-11T12:00:00+02:00' }).success).toBe(
      false,
    );
    expect(ClientEvent.safeParse({ ...base, clientMono: -1 }).success).toBe(false);
  });

  it('accepts a missing clock offset (before the first sync)', () => {
    const { clockOffsetMs, ...event } = sampleEvent('page.state');
    expect(ClientEvent.safeParse(event).success).toBe(true);
  });

  it('rejects a code.edit without changes and output over the limit', () => {
    const edit = sampleEvent('code.edit');
    expect(
      ClientEvent.safeParse({ ...edit, payload: { ...edit.payload, changes: [] } }).success,
    ).toBe(false);
    const run = sampleEvent('code.run');
    const long = { ...run, payload: { ...run.payload, stdout: 'x'.repeat(4_097) } };
    expect(ClientEvent.safeParse(long).success).toBe(false);
  });

  it('rejects slider answers outside 1–9', () => {
    const response = sampleEvent('checkin.response');
    const bad = { ...response, payload: { ...response.payload, valence: 10 } };
    expect(ClientEvent.safeParse(bad).success).toBe(false);
  });
});

describe('event type helpers', () => {
  it('knows the event types', () => {
    expect(isEventType('code.run')).toBe(true);
    expect(isEventType('signal.face')).toBe(true);
    expect(isEventType('signal.video')).toBe(false);
  });

  it('treats signal.* as biometric', () => {
    expect(isBiometricType('signal.face')).toBe(true);
    expect(isBiometricType('signal.mouse')).toBe(true);
    expect(isBiometricType('code.run')).toBe(false);
  });
});
