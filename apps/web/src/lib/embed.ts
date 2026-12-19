/**
 * EMBED_ORIGINS: the course platforms, such as https://tim.jyu.fi, that may show participant pages
 * in a frame (docs/integrations.md). Read when the web app is built, like its other headers.
 */

/** Pages a platform may frame: joining and the study pages. Never the researchers' pages. */
export const EMBEDDABLE_PATHS = ['/join', '/join/:path*', '/study/:path*'] as const;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The origins in the setting, separated by spaces or commas. Each must be an https origin with no
 * path; plain http only for this computer, for tests. Throws on anything else, so a typo stops the
 * build instead of quietly allowing nothing, or too much.
 */
export function parseEmbedOrigins(value: string | undefined): string[] {
  const origins: string[] = [];
  for (const entry of (value ?? '').split(/[\s,]+/).filter(Boolean)) {
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      throw new Error(`EMBED_ORIGINS: "${entry}" is not an address such as https://tim.jyu.fi`);
    }
    const local = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
    if (url.protocol !== 'https:' && !local) {
      throw new Error(`EMBED_ORIGINS: "${entry}" must start with https://`);
    }
    if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
      throw new Error(
        `EMBED_ORIGINS: "${entry}" must be an origin only, such as ${url.origin}, with no path`,
      );
    }
    if (url.hostname.includes('*')) {
      throw new Error(`EMBED_ORIGINS: "${entry}": name each platform, without wildcards`);
    }
    if (!origins.includes(url.origin)) origins.push(url.origin);
  }
  return origins;
}

/** The CSP frame-ancestors source list for participant pages: 'none' unless origins are set. */
export function frameAncestors(origins: readonly string[]): string {
  return origins.length === 0 ? "'none'" : origins.join(' ');
}
