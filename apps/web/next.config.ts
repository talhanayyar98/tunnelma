import path from 'node:path';

import type { NextConfig } from 'next';

// The browser only ever talks to this server; /api/* is forwarded to the API, so there is no
// CORS and nothing cross-origin for browser extensions to break. Rewrites are fixed at build
// time (also in the standalone server), so Docker passes API_INTERNAL_URL as a build argument.
const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';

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
  rewrites() {
    return Promise.resolve([{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }]);
  },
};

export default config;
