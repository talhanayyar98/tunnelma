import { HealthResponse } from '@tunnelma/shared';

export type ConnectionState =
  { kind: 'checking' } | { kind: 'ok' } | { kind: 'degraded' } | { kind: 'unreachable' };

/** Turns the API's answer (or the lack of one) into what the page shows. */
export function connectionState(response: { ok: boolean; body: unknown } | null): ConnectionState {
  if (!response?.ok) return { kind: 'unreachable' };
  const parsed = HealthResponse.safeParse(response.body);
  if (!parsed.success) return { kind: 'unreachable' };
  return { kind: parsed.data.status };
}

export const CONNECTION_TEXT: Record<ConnectionState['kind'], string> = {
  checking: 'Checking the connection…',
  ok: 'Connected: the API and the database are running.',
  degraded: 'The API is running, but it cannot reach the database.',
  unreachable: 'The API cannot be reached.',
};
