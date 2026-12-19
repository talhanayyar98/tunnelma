import { newId } from '@tunnelma/shared';
import { describe, expect, it } from 'vitest';

import { routeOf } from './client';

describe('routeOf', () => {
  it('replaces ids, so requests group by route', () => {
    expect(routeOf('POST', `/api/sessions/${newId()}/support`)).toBe(
      'POST /api/sessions/:id/support',
    );
    expect(routeOf('GET', `/api/studies/${newId()}/export?x=1`)).toBe(
      'GET /api/studies/:id/export',
    );
    expect(routeOf('POST', '/api/events')).toBe('POST /api/events');
  });

  it('replaces the join code', () => {
    expect(routeOf('GET', '/api/join/TRYME2')).toBe('GET /api/join/:code');
  });
});
