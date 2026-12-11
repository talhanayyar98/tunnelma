import { describe, expect, it } from 'vitest';

import { CheckinConfig, DEFAULT_CHECKIN_CONFIG } from './checkins';
import { JoinRequest } from './api';
import { JOIN_CODE_ALPHABET, JoinCode, ParticipantCode, PersonalCodeInput } from './entities';
import { Id, newId, Slug } from './ids';

describe('ids', () => {
  it('makes UUIDv7 ids that sort by creation time', () => {
    const ids = Array.from({ length: 50 }, () => newId());
    for (const id of ids) expect(Id.safeParse(id).success).toBe(true);
    expect([...ids].sort()).toEqual(ids);
  });

  it('accepts slugs and rejects other strings', () => {
    expect(Slug.safeParse('py-loops').success).toBe(true);
    expect(Slug.safeParse('Py Loops').success).toBe(false);
    expect(Slug.safeParse('-loops').success).toBe(false);
  });
});

describe('JoinCode', () => {
  it('uses six characters without look-alikes', () => {
    expect(JoinCode.safeParse('TRYME2').success).toBe(true);
    expect(JoinCode.safeParse('DEMO01').success).toBe(false);
    expect(JoinCode.safeParse('tryme2').success).toBe(false);
    expect(JOIN_CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });
});

describe('CheckinConfig', () => {
  it('accepts the defaults', () => {
    expect(CheckinConfig.parse(DEFAULT_CHECKIN_CONFIG)).toEqual(DEFAULT_CHECKIN_CONFIG);
  });

  it('rejects duplicate item ids', () => {
    const items = [
      { id: 'bored', label: 'Bored' },
      { id: 'bored', label: 'Also bored' },
    ];
    expect(CheckinConfig.safeParse({ ...DEFAULT_CHECKIN_CONFIG, items }).success).toBe(false);
  });
});

describe('participant codes', () => {
  it('number participants with P and test participants with T', () => {
    expect(ParticipantCode.safeParse('P001').success).toBe(true);
    expect(ParticipantCode.safeParse('T012').success).toBe(true);
    expect(ParticipantCode.safeParse('X001').success).toBe(false);
  });

  it('read personal codes however they are typed', () => {
    expect(PersonalCodeInput.parse('k7mp-4qxt')).toBe('K7MP-4QXT');
    expect(PersonalCodeInput.parse(' K7MP 4QXT ')).toBe('K7MP-4QXT');
    expect(PersonalCodeInput.parse('k7mp4qxt')).toBe('K7MP-4QXT');
    expect(PersonalCodeInput.safeParse('K7MP-4QX').success).toBe(false);
    // Look-alikes are not in the alphabet, so a code with 0 or O is a typing mistake.
    expect(PersonalCodeInput.safeParse('K7MP-40XT').success).toBe(false);
  });

  it('join with the study code or a personal code', () => {
    const answer = { consentVersion: 1, choices: {} };
    expect(JoinRequest.parse({ joinCode: 'TRYME2', ...answer })).toEqual({
      joinCode: 'TRYME2',
      ...answer,
    });
    expect(JoinRequest.parse({ personalCode: 'k7mp4qxt', ...answer })).toEqual({
      personalCode: 'K7MP-4QXT',
      ...answer,
    });
    expect(JoinRequest.safeParse(answer).success).toBe(false);
  });
});
