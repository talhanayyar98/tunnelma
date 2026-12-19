import { describe, expect, it } from 'vitest';

import { frameAncestors, parseEmbedOrigins } from './embed';

describe('parseEmbedOrigins', () => {
  it('allows nothing when unset or empty', () => {
    expect(parseEmbedOrigins(undefined)).toEqual([]);
    expect(parseEmbedOrigins('  ')).toEqual([]);
  });

  it('reads origins separated by spaces or commas, once each', () => {
    expect(
      parseEmbedOrigins('https://tim.jyu.fi, https://moodle.uni.fi:8443  https://tim.jyu.fi/'),
    ).toEqual(['https://tim.jyu.fi', 'https://moodle.uni.fi:8443']);
  });

  it('lowercases the host, as browsers compare it', () => {
    expect(parseEmbedOrigins('https://TIM.jyu.fi')).toEqual(['https://tim.jyu.fi']);
  });

  it('allows plain http only for this computer', () => {
    expect(parseEmbedOrigins('http://127.0.0.1:3999 http://localhost:8080')).toEqual([
      'http://127.0.0.1:3999',
      'http://localhost:8080',
    ]);
    expect(() => parseEmbedOrigins('http://tim.jyu.fi')).toThrow('must start with https://');
  });

  it('refuses paths, wildcards and other words', () => {
    expect(() => parseEmbedOrigins('https://tim.jyu.fi/view/course')).toThrow('origin only');
    expect(() => parseEmbedOrigins('https://tim.jyu.fi?x=1')).toThrow('origin only');
    expect(() => parseEmbedOrigins('https://*.jyu.fi')).toThrow('without wildcards');
    expect(() => parseEmbedOrigins('*')).toThrow('not an address');
    expect(() => parseEmbedOrigins("'self'")).toThrow('not an address');
  });
});

describe('frameAncestors', () => {
  it('is none without origins, else the origins', () => {
    expect(frameAncestors([])).toBe("'none'");
    expect(frameAncestors(['https://tim.jyu.fi', 'https://moodle.uni.fi'])).toBe(
      'https://tim.jyu.fi https://moodle.uni.fi',
    );
  });
});
