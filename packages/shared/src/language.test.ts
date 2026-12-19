import { describe, expect, it } from 'vitest';

import {
  CHECKIN_WORDING,
  CheckinConfig,
  checkinReason,
  DEFAULT_CHECKIN_CONFIG,
  DEFAULT_CHECKIN_ITEMS,
  defaultCheckinConfig,
  rewordCheckins,
} from './checkins';
import { defaultConsentText, generatedHintsConsent } from './consent';
import { DISCLOSURE, generatedHintsDisclosure } from './disclosure';
import { MEMBER_LABEL_NAMES, MEMBER_LABELS } from './groups';
import { listOf, STUDY_LANGUAGES } from './language';

describe('Finnish texts', () => {
  it('say as much as the English ones', () => {
    for (const key of ['recorded', 'notRecorded'] as const) {
      expect(DISCLOSURE.fi[key]).toHaveLength(DISCLOSURE.en[key].length);
      expect(DISCLOSURE.fi.group[key]).toHaveLength(DISCLOSURE.en.group[key].length);
    }
    expect(DISCLOSURE.fi.group.withdrawal).not.toBe(DISCLOSURE.en.group.withdrawal);
    expect(defaultConsentText('fi').split('\n## ')).toHaveLength(
      defaultConsentText('en').split('\n## ').length,
    );
    for (const language of STUDY_LANGUAGES) {
      expect(Object.keys(MEMBER_LABEL_NAMES[language])).toEqual([...MEMBER_LABELS]);
    }
  });

  it('name the provider in the language of the study', () => {
    expect(generatedHintsDisclosure('gemini', 'fi')).toContain('Googlelle');
    expect(generatedHintsConsent('gemini', 'fi')).toContain(
      generatedHintsDisclosure('gemini', 'fi'),
    );
    expect(generatedHintsConsent('gemini')).toContain(generatedHintsDisclosure('gemini'));
  });
});

describe('default check-ins', () => {
  it('keep the answer ids in every language, with a label for each', () => {
    for (const language of STUDY_LANGUAGES) {
      const config = defaultCheckinConfig(language);
      expect(CheckinConfig.parse(config)).toEqual(config);
      expect(config.items.map((i) => i.id)).toEqual(DEFAULT_CHECKIN_ITEMS.map((i) => i.id));
      expect(Object.keys(CHECKIN_WORDING[language].labels)).toEqual(
        DEFAULT_CHECKIN_ITEMS.map((i) => i.id),
      );
    }
    expect(defaultCheckinConfig('en')).toEqual(DEFAULT_CHECKIN_CONFIG);
    expect(defaultCheckinConfig('fi').prompt).toBe('Miltä sinusta tuntuu juuri nyt?');
  });

  it('say why a check-in appeared', () => {
    const config = DEFAULT_CHECKIN_CONFIG;
    expect(checkinReason('timer', config)).toBe('Regular check-in, about every 5 min of task time');
    expect(checkinReason('failed_runs', config)).toBe('3 failed runs in 2 min');
    expect(checkinReason('idle_after_error', config, 'fi')).toBe(
      'Ei muokkauksia 90 s aikana epäonnistuneen suorituksen jälkeen',
    );
  });
});

describe('listOf', () => {
  it('joins with the language’s own "and"', () => {
    expect(listOf(['a'])).toBe('a');
    expect(listOf(['a', 'b', 'c'])).toBe('a, b and c');
    expect(listOf(['a', 'b', 'c'], 'fi')).toBe('a, b ja c');
  });
});

describe('rewordCheckins', () => {
  it('rewords only what still has the default wording', () => {
    const english = defaultCheckinConfig('en');
    const edited = {
      ...english,
      items: english.items.map((item) =>
        item.id === 'bored' ? { ...item, label: 'Restless' } : item,
      ),
    };
    const finnish = rewordCheckins(edited, 'en', 'fi');
    expect(finnish.prompt).toBe(CHECKIN_WORDING.fi.prompt);
    expect(finnish.items.find((i) => i.id === 'confused')?.label).toBe('Hämmentynyt');
    expect(finnish.items.find((i) => i.id === 'bored')?.label).toBe('Restless');
    expect(finnish.intervalSec).toBe(english.intervalSec);
    expect(rewordCheckins(defaultCheckinConfig('fi'), 'fi', 'en')).toEqual(english);
  });
});
