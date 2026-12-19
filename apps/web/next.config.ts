import path from 'node:path';

import type { NextConfig } from 'next';

import { EMBEDDABLE_PATHS, frameAncestors, parseEmbedOrigins } from './src/lib/embed';

// The browser only ever talks to this server; /api/* is forwarded to the API, so there is no
// CORS and nothing cross-origin for browser extensions to break. Rewrites are fixed at build
// time (also in the standalone server), so Docker passes API_INTERNAL_URL as a build argument.
const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
const dev = process.env.NODE_ENV === 'development';
// Course platforms that may show participant pages in a frame; none by default.
const embedOrigins = parseEmbedOrigins(process.env.EMBED_ORIGINS);

/**
 * Every page may load from and connect to this server only: whatever a page's code does, nothing
 * goes to another origin. No other site may show Tunnelma in a frame, except participant pages in
 * the platforms of EMBED_ORIGINS. Monaco, Pyodide and MediaPipe are served from here. Next's inline
 * scripts need 'unsafe-inline', Pyodide and MediaPipe need 'wasm-unsafe-eval', and the dev
 * server's refresh needs 'unsafe-eval'.
 */
const pageCsp = (ancestors: string): string =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "media-src 'self' blob: mediastream:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${ancestors}`,
  ].join('; ');

/** The face worker runs under the policy of its own script: its files only, from this server. */
const FACE_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'";

/**
 * Lab studies ask for the camera; nothing may use the microphone, location or screen, and no
 * other site's frame the camera. Every page allows it, not only study pages: Next moves between
 * pages without loading a new document, so a participant who opened /join keeps its policy.
 */
const PERMISSIONS = 'camera=(self), microphone=(), geolocation=(), display-capture=()';

const PAGE_HEADERS = [
  { key: 'Content-Security-Policy', value: pageCsp("'none'") },
  { key: 'Permissions-Policy', value: PERMISSIONS },
  // Links to other sites do not tell them which page, such as a study's, they came from.
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
];

const config: NextConfig = {
  // Docker builds a self-contained server; local `next start` uses the normal output.
  ...(process.env.NEXT_OUTPUT === 'standalone' && { output: 'standalone' }),
  // Next always runs from apps/web, so the monorepo root is two levels up.
  outputFileTracingRoot: path.resolve(process.cwd(), '../..'),
  transpilePackages: ['@tunnelma/shared', '@tunnelma/tasks'],
  poweredByHeader: false,
  // Stop `next dev` and `next build` from writing an AGENTS.md into the project.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // A later rule's header replaces an earlier one's for the paths both match.
  headers() {
    return Promise.resolve([
      // Every path but /api, whose headers the API sets.
      { source: '/:path((?!api/).*)', headers: PAGE_HEADERS },
      ...(embedOrigins.length > 0
        ? EMBEDDABLE_PATHS.map((source) => ({
            source,
            headers: [
              { key: 'Content-Security-Policy', value: pageCsp(frameAncestors(embedOrigins)) },
            ],
          }))
        : []),
      { source: '/face/:path*', headers: [{ key: 'Content-Security-Policy', value: FACE_CSP }] },
    ]);
  },
  rewrites() {
    return Promise.resolve([{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }]);
  },
};

export default config;
