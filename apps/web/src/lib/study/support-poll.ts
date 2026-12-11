/**
 * Asks the server for hints every few seconds while the tasks are on screen. Every condition
 * polls the same way, so the network traffic does not show which one a participant is in. The
 * page's events are sent first, so the rules see everything up to now.
 */
import type { HintShownPayload } from '@tunnelma/shared';
import { SupportPollResponse } from '@tunnelma/shared';

import { api, ApiRequestError } from '../api';

export const SUPPORT_POLL_MS = 5_000;

export interface SupportPollOptions {
  sessionId: string;
  token: string;
  logger: { flush: () => Promise<void>; now: () => number };
  onHints: (hints: HintShownPayload[]) => void;
  isVisible?: () => boolean;
  /** For tests. */
  request?: (sessionMs: number) => Promise<HintShownPayload[]>;
  intervalMs?: number;
}

export class SupportPoller {
  readonly #o: SupportPollOptions;
  #timer: ReturnType<typeof setInterval> | undefined;
  #busy = false;
  #stopped = false;

  constructor(options: SupportPollOptions) {
    this.#o = options;
  }

  start(): void {
    if (this.#timer !== undefined || this.#stopped) return;
    this.#timer = setInterval(() => {
      void this.poll();
    }, this.#o.intervalMs ?? SUPPORT_POLL_MS);
  }

  stop(): void {
    if (this.#timer !== undefined) clearInterval(this.#timer);
    this.#timer = undefined;
  }

  /** One poll; skipped while the page is hidden or the last poll is still under way. */
  async poll(): Promise<void> {
    if (this.#busy || this.#stopped || !(this.#o.isVisible?.() ?? true)) return;
    this.#busy = true;
    try {
      await this.#o.logger.flush();
      this.#o.onHints(await this.#request(this.#o.logger.now()));
    } catch (error) {
      // The session ended, or the server no longer knows the participant: stop asking. Anything
      // else (offline, a server error) is tried again at the next poll.
      if (error instanceof ApiRequestError && [401, 404, 409, 410].includes(error.status)) {
        this.#stopped = true;
        this.stop();
      }
    } finally {
      this.#busy = false;
    }
  }

  #request(sessionMs: number): Promise<HintShownPayload[]> {
    if (this.#o.request) return this.#o.request(sessionMs);
    return api(`/sessions/${this.#o.sessionId}/support`, {
      method: 'POST',
      token: this.#o.token,
      body: { sessionMs },
      schema: SupportPollResponse,
    }).then((res) => res.hints);
  }
}
