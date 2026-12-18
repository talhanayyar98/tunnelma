import path from 'node:path';

import type { NextConfig } from 'next';

// The browser only ever talks to this server; /api/* is forwarded to the API, so there is no
// CORS and nothing cross-origin for browser extensions to break. Rewrites are fixed at build
// time (also in the standalone server), so Docker passes API_INTERNAL_URL as a build argument.
const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
const dev = process.env.NODE_ENV === 'development';

/**
 * The study pages, where participants work and lab signals run, may connect only to this server:
 * whatever the page's code does, nothing goes to another origin. Next's inline scripts need
 * 'unsafe-inline', Pyodide and MediaPipe need 'wasm-unsafe-eval', and the dev server's refresh
 * needs 'unsafe-eval'.
 */
const STUDY_CSP = [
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
  "frame-ancestors 'none'",
].join('; ');

/** The face worker runs under the policy of its own script: its files only, from this server. */
const FACE_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'";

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
  headers() {
    return Promise.resolve([
      { source: '/study/:path*', headers: [{ key: 'Content-Security-Policy', value: STUDY_CSP }] },
      {
        source: '/face/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: FACE_CSP },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ]);
  },
  rewrites() {
    return Promise.resolve([{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }]);
  },
};

export default config;
