# ADR 0013: A live connection for group sessions

- Status: Accepted
- Date: 2026-12-12

## Context

In Phase 3, participants work together in a shared editor, chat, and see each other's runs and the collaboration prompts. All of this needs messages from the server as soon as something happens, which the HTTP calls of Phases 1 and 2 cannot give. ADR 0002 sends every call through the web server and left open whether WebSocket connections pass through its rewrites as well.

## Decision

- **One WebSocket per browser in a group session**, at `/api/live`, through the same Next.js rewrite as every other API call. Solo sessions do not open one.
- **Forwarding tested** with Next.js 16.5.1, under `next dev` and with the standalone build that the Docker image runs. Text and binary frames, 200 kB messages, the server's own close codes and a browser that disappears without closing all pass through. No reverse proxy is needed.
- **Login with the first message.** The browser sends `hello` with its participant token and session id; the server closes a socket that sends anything else first, or nothing within 5 s. The token never appears in a URL, where proxies and logs would keep it. No cookie is involved, so another site cannot open a connection in a participant's name.
- **Two kinds of frame.** Binary frames carry Yjs messages (document sync and cursors, from `y-protocols`) for the group's document. Text frames carry JSON messages, checked with Zod schemas in `packages/shared/src/live.ts`.
- **A small server of our own**, built on `ws`, `yjs` and `y-protocols`. `y-websocket`'s browser side puts its parameters in the URL and cannot carry other messages on its socket, and its server side has moved to `@y/websocket-server`, which needs the Yjs 14 prerelease.
- **Heartbeat.** The server pings every 15 s and closes a connection that has not answered the previous ping, so a lost network shows as offline within about 30 s.
- **Rooms in memory.** The API keeps one room per active group: its document, the connected members and the script timers. The document is saved to MongoDB, so a restart loses only the connections.

## Consequences

- Tunnelma runs one API process. Several processes would need sticky routing of every group to one process; this belongs to the Phase 5 scale test.
- The web server does not add `X-Forwarded-For` to forwarded upgrades, so limits on the live connection are per socket and per participant, not per address.
- Browsers reconnect with backoff after a restart or a network gap; the shared document catches up when they do.
- The end-to-end test of group work goes through the web server, so CI checks the forwarding with the dev servers and with production builds.
- This settles the open point of ADR 0002.
