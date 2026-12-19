/**
 * Every route of the API: who may call it and the rate limit on it beyond the login. Every route
 * also validates its input with a schema from @tunnelma/shared. route-list.test.ts fails when a
 * route is added, removed or renamed without its line here, and checks each line's access
 * against the API. `pnpm routes` writes it, with the limits, into the threat model
 * (docs/security/threat-model.md), and the test fails when that copy is out of date.
 *
 * The live connection, /api/live, is a WebSocket: the participant's token in its first message
 * opens it, and the `live` and `chat` limits apply to it.
 */
import type { ResearcherRole } from '@tunnelma/shared';

import type { LimitName } from './limits';
import { LIMITS } from './limits';

/**
 * public: anyone. participant: a participant's token. viewer, researcher, admin: a researcher
 * logged in with at least that role (ADR 0005).
 */
export type Access = 'public' | 'participant' | ResearcherRole;

export interface ApiRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  access: Access;
  limit: LimitName | null;
}

const route = (
  method: ApiRoute['method'],
  path: string,
  access: Access,
  limit: LimitName | null = null,
): ApiRoute => ({ method, path: `/api${path}`, access, limit });

export const ROUTES: readonly ApiRoute[] = [
  // ----- Anyone -----
  route('GET', '/health', 'public'),
  route('GET', '/time', 'public'),
  route('POST', '/auth/login', 'public', 'login'),
  route('POST', '/auth/logout', 'public'),
  route('GET', '/join/:code', 'public', 'codes'),
  route('POST', '/participants', 'public', 'codes'),
  route('POST', '/participants/login', 'public', 'codes'),

  // ----- Participants -----
  route('GET', '/participants/me', 'participant'),
  route('POST', '/participants/me/withdraw', 'participant'),
  route('POST', '/sessions', 'participant'),
  route('POST', '/sessions/:id/end', 'participant'),
  route('POST', '/sessions/:id/support', 'participant', 'support'),
  route('POST', '/sessions/:id/questionnaires', 'participant'),
  route('POST', '/events', 'participant', 'events'),

  // ----- Researchers: reading -----
  route('GET', '/auth/me', 'viewer'),
  route('POST', '/auth/password', 'viewer', 'login'),
  route('GET', '/studies', 'viewer'),
  route('GET', '/studies/:id', 'viewer'),
  route('GET', '/studies/:id/conditions', 'viewer'),
  route('GET', '/studies/:id/participants', 'viewer'),
  route('GET', '/studies/:id/questionnaires', 'viewer'),
  route('GET', '/studies/:id/sessions', 'viewer'),
  route('GET', '/studies/:id/sessions/:ref/events', 'viewer'),
  route('GET', '/studies/:id/quality', 'viewer'),
  route('GET', '/studies/:id/live', 'viewer'),
  route('GET', '/studies/:id/groups', 'viewer'),
  route('GET', '/studies/:id/groups/:code', 'viewer'),
  route('GET', '/studies/:id/llm/usage', 'viewer'),
  route('GET', '/sessions/:id/events', 'viewer'),
  route('GET', '/groups/:id', 'viewer'),
  // One study's log (?studyId=); the whole log is for admins only.
  route('GET', '/audit', 'viewer'),
  route('GET', '/tasks', 'viewer'),
  route('GET', '/tasks/:id', 'viewer'),
  route('GET', '/tasks/:id/versions/:version', 'viewer'),
  route('GET', '/tasks/:id/yaml', 'viewer'),
  route('GET', '/task-sets', 'viewer'),
  route('GET', '/task-sets/:id', 'viewer'),
  route('GET', '/task-sets/:id/yaml', 'viewer'),
  route('GET', '/llm/providers', 'viewer'),
  route('GET', '/llm/prompts', 'viewer'),
  route('GET', '/ml/models', 'viewer'),

  // ----- Researchers: changing, exporting -----
  route('POST', '/studies', 'researcher'),
  route('PATCH', '/studies/:id', 'researcher'),
  route('POST', '/studies/:id/join-code', 'researcher'),
  route('POST', '/studies/:id/task-versions', 'researcher'),
  route('POST', '/studies/:id/conditions', 'researcher'),
  route('PATCH', '/conditions/:id', 'researcher'),
  route('DELETE', '/conditions/:id', 'researcher'),
  route('POST', '/studies/:id/participants', 'researcher'),
  route('POST', '/participants/:id/withdraw', 'researcher'),
  route('POST', '/studies/:id/questionnaires', 'researcher'),
  route('PUT', '/questionnaires/:id', 'researcher'),
  route('DELETE', '/questionnaires/:id', 'researcher'),
  route('GET', '/studies/:id/export', 'researcher', 'exports'),
  route('POST', '/studies/:id/llm/try', 'researcher', 'llmTry'),
  route('POST', '/tasks', 'researcher'),
  route('POST', '/tasks/import', 'researcher'),
  route('PUT', '/tasks/:id', 'researcher'),
  route('DELETE', '/tasks/:id', 'researcher'),
  route('POST', '/tasks/:id/archive', 'researcher'),
  route('POST', '/tasks/:id/restore', 'researcher'),
  route('POST', '/tasks/:id/tested', 'researcher'),
  route('POST', '/task-sets', 'researcher'),
  route('PUT', '/task-sets/:id', 'researcher'),
  route('POST', '/task-sets/:id/archive', 'researcher'),
  route('POST', '/task-sets/:id/restore', 'researcher'),

  // ----- Admins: accounts -----
  route('GET', '/researchers', 'admin'),
  route('POST', '/researchers', 'admin'),
  route('PATCH', '/researchers/:id', 'admin'),
];

const WHO: Record<Access, string> = {
  public: 'anyone',
  participant: 'participant',
  viewer: 'viewer',
  researcher: 'researcher',
  admin: 'admin',
};

const minutes = (ms: number): string =>
  ms < 60_000 ? `${String(ms / 1000)} s` : `${String(ms / 60_000)} min`;

/** The route list and the limits as Markdown tables. */
export function routeTables(): string {
  const routes = ROUTES.map(
    (r) => `| ${r.method} | \`${r.path}\` | ${WHO[r.access]} | ${r.limit ?? ''} |`,
  );
  const limits = Object.entries(LIMITS).map(
    ([name, l]) =>
      `| ${name} | ${String(l.max)} ${l.counts} per ${l.per} in ${minutes(l.windowMs)} | ${l.why} |`,
  );
  return [
    '| Method | Path | Who (at least) | Limit |',
    '| --- | --- | --- | --- |',
    ...routes,
    '',
    '| Limit | At most | Against |',
    '| --- | --- | --- |',
    ...limits,
  ].join('\n');
}

const START = '<!-- routes: written by `pnpm routes` from apps/api/src/route-list.ts -->';
const END = '<!-- routes: end -->';

/** The document with the tables between its markers brought up to date. */
export function withRouteTables(doc: string): string {
  const start = doc.indexOf(START);
  const end = doc.indexOf(END);
  if (start < 0 || end < start)
    throw new Error(`The document needs the markers ${START} and ${END}.`);
  return `${doc.slice(0, start + START.length)}\n\n${routeTables()}\n\n${doc.slice(end)}`;
}
