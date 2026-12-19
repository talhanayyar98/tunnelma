import type { Server } from 'node:http';

/**
 * How long the API keeps an idle connection open for its next request.
 *
 * Only the web server connects to the API, and its forwarding keeps idle connections for 5 s
 * (Node's global agent; less if the API announces less). With Node's own default of 5 s here, the
 * two sides close idle connections within a second or two of each other, and when the web server's
 * event loop runs late it can send a request on a connection the API has just closed: the request
 * is lost and the student gets a 500 (ECONNRESET in the web server's log). The load test saw two
 * in 43,000 requests (docs/scale-test.md). Keeping connections far longer here means the web server
 * always closes an idle connection first.
 */
export const KEEP_ALIVE_TIMEOUT_MS = 65_000;

/** Sets the idle-connection limits on the API's server. */
export function keepIdleConnections(server: Server): void {
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  // Waiting for a request's headers must not cut an idle connection short either.
  server.headersTimeout = KEEP_ALIVE_TIMEOUT_MS + 1_000;
}
