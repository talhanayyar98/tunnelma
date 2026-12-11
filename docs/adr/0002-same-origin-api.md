# ADR 0002: The browser reaches the API through the web server

- Status: Accepted
- Date: 2026-12-11

## Context

The web app needs the API. Calling the API on another origin needs CORS and cross-site cookie settings, and privacy settings or browser extensions can block it. Some participants will be on school networks with strict filtering.

## Decision

- The browser only talks to the web server. Next.js rewrites forward `/api/*` to the API at `API_INTERNAL_URL` (default `http://127.0.0.1:4000`).
- Rewrites are fixed when the web app is built, so Docker passes `API_INTERNAL_URL` as a build argument.
- Ports: web 3000, API 4000, MongoDB 27018 on the host. 27018 avoids clashing with a local `mongod` on 27017. Port 5000 is avoided because macOS uses it for AirPlay.
- The API listens on 127.0.0.1 by default. In containers it listens on 0.0.0.0, but compose publishes every port on 127.0.0.1 only.

## Consequences

- No CORS setup, and future session cookies can be first-party. The authentication approach itself is a separate decision.
- Each API call makes one extra local hop through the web server, which is negligible at study scale.
- The Next.js 16.5 server also forwards WebSocket upgrades on these rewrites, but the documentation does not cover it. Phase 3 (live collaboration) must test this path, and fall back to a reverse proxy in front of both servers if it is not reliable.
