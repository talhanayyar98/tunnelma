/**
 * What the load test needs on the server, made through the researcher API: a task set with the
 * bundled tasks and two open course studies, one for solo work with scripted hints and one for
 * pairs with chat and collaboration prompts. Both estimate states with the given model.
 */
import type { CheckinConfig } from '@tunnelma/shared';
import {
  DEFAULT_COLLABORATION,
  DEFAULT_SUPPORT,
  defaultConsentText,
  sessionTitle,
} from '@tunnelma/shared';

import type { Client } from './client';

/** The tasks of the session, in order: all the bundled ones. */
export const LOAD_TASKS = [
  'py-variables',
  'py-conditionals',
  'py-loops',
  'py-strings',
  'py-lists',
  'py-functions',
  'py-debugging',
];

/**
 * Sessions in each study's schedule, each with all the tasks. Students who finish one before
 * the class ends start the next.
 */
export const LOAD_SESSIONS = 8;

export interface LoadStudy {
  id: string;
  title: string;
  joinCode: string;
  checkins: CheckinConfig;
}

/** Logs in and returns the login cookie for later requests. */
export async function logIn(client: Client, email: string, password: string): Promise<string> {
  const { headers } = await client.request('/api/auth/login', { body: { email, password } });
  const cookie = headers
    .getSetCookie()
    .map((c) => c.split(';')[0] ?? '')
    .find((c) => c.startsWith('tunnelma_login='));
  if (!cookie) throw new Error('The login answer set no login cookie.');
  return cookie;
}

export async function createStudies(
  client: Client,
  cookie: string,
  options: { stamp: string; model: string | null; solo: boolean; pairs: boolean },
): Promise<{ solo: LoadStudy | null; pairs: LoadStudy | null }> {
  const { taskSet } = await client.json<{ taskSet: { id: string } }>('/api/task-sets', {
    body: { title: `Load test ${options.stamp}`, taskIds: LOAD_TASKS },
    cookie,
  });
  const make = async (kind: 'solo' | 'pairs'): Promise<LoadStudy> => {
    const title = `Load test ${options.stamp}: ${kind === 'solo' ? 'solo' : 'pairs'}`;
    const { study } = await client.json<{ study: LoadStudy }>('/api/studies', {
      body: {
        title,
        description: 'Made by `pnpm load`. Its participants are simulated.',
        mode: 'course',
        consentText: defaultConsentText('en'),
        schedule: Array.from({ length: LOAD_SESSIONS }, (_, i) => ({
          title: sessionTitle(i + 1, 'en'),
          taskSetId: taskSet.id,
          opensAt: null,
          minGapHours: null,
        })),
        ...(options.model !== null && { estimation: { model: options.model } }),
      },
      cookie,
    });
    const { conditions } = await client.json<{ conditions: { id: string }[] }>(
      `/api/studies/${study.id}/conditions`,
      { cookie },
    );
    const conditionId = conditions[0]?.id ?? '';
    await client.json(`/api/conditions/${conditionId}`, {
      method: 'PATCH',
      cookie,
      body: {
        name: kind === 'solo' ? 'Scripted hints' : 'Pairs with prompts',
        support: { ...DEFAULT_SUPPORT, type: 'scripted' },
        ...(kind === 'pairs' && {
          groupSize: 2,
          collaboration: {
            ...DEFAULT_COLLABORATION,
            explainBeforeRun: { ...DEFAULT_COLLABORATION.explainBeforeRun, show: true },
            turnTaking: { ...DEFAULT_COLLABORATION.turnTaking, show: true },
          },
        }),
      },
    });
    const opened = await client.json<{ study: LoadStudy }>(`/api/studies/${study.id}`, {
      method: 'PATCH',
      cookie,
      body: { status: 'active' },
    });
    return opened.study;
  };
  return {
    solo: options.solo ? await make('solo') : null,
    pairs: options.pairs ? await make('pairs') : null,
  };
}
