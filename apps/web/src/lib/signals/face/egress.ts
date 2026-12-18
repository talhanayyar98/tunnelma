/**
 * Network egress guards for the face engine.
 *
 * MediaPipe Tasks ≥ 1.0 POSTs usage metrics to Google (odml.pa.googleapis.com) every 60 s and on
 * close(), with no opt-out. It uses the global `fetch` and stops after the first failure. The
 * worker's guard records what it refused. From the study kit's face package.
 */

const BLOCKED = 'blocked by the face egress guard';

function urlOf(input: RequestInfo | URL, base: string): URL | null {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new URL(raw, base);
  } catch {
    return null;
  }
}

function describe(url: URL | null): string {
  return url ? `${url.origin}${url.pathname}` : 'unparseable URL';
}

/**
 * Worker scope: allow only the listed URLs (the model and wasm binary); refuse every other
 * `fetch`, and disable XMLHttpRequest, WebSocket and EventSource. `importScripts` is limited to
 * the listed scripts (the wasm loader). The worker is ours, so an allowlist is safe here.
 */
export function guardWorkerScope(allowed: readonly string[], blocked: string[]): void {
  const scope = globalThis as unknown as Record<string, unknown> & {
    fetch: typeof fetch;
    location: { href: string };
  };
  const allow = new Set(allowed.map((u) => new URL(u).href.split('#')[0]));
  const realFetch = scope.fetch.bind(globalThis);
  scope.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input, scope.location.href);
    if (!url || !allow.has(url.href.split('#')[0] ?? '')) {
      blocked.push(describe(url));
      return Promise.reject(new TypeError(BLOCKED));
    }
    return realFetch(input, init);
  };
  for (const name of ['XMLHttpRequest', 'WebSocket', 'EventSource']) {
    if (name in scope) {
      scope[name] = function Blocked() {
        blocked.push(name);
        throw new TypeError(`${name} is disabled in the face worker`);
      };
    }
  }
  const realImport = scope.importScripts as ((...urls: string[]) => void) | undefined;
  if (typeof realImport === 'function') {
    scope.importScripts = (...urls: string[]) => {
      for (const u of urls) {
        const url = urlOf(u, scope.location.href);
        if (!url || !allow.has(url.href)) {
          blocked.push(describe(url));
          throw new TypeError(`importScripts ${BLOCKED}`);
        }
      }
      realImport.apply(globalThis, urls);
    };
  }
}
