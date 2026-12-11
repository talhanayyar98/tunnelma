# Tunnelma

An open research platform for studying emotions in collaborative programming.

Students solve programming tasks, alone or in pairs, in a browser-based code editor. Tunnelma records coding activity, short emotion check-ins, collaboration and, in lab studies with consent, webcam and mouse features on one synchronized timeline. Researchers create studies, watch sessions and export clean, documented datasets.

> **Status: Step 0 (project scaffold).** The web app shows a hello page that checks the connection to the API and the database. See [docs/PROGRESS.md](docs/PROGRESS.md).

## Principles

- Works fully without a camera; coding events and self-reports are the core.
- Two modes: `course` mode never loads biometric modules and the API rejects biometric events; `lab` mode allows webcam and mouse signals where the study enables them and the participant consents.
- No raw video leaves the browser, only computed features.
- Pseudonymous by design: participants join with a study code, never with a name or email.
- Every hint or prompt shows why it appeared.
- Research-grade data: timestamped, versioned, deduplicated and documented in a data dictionary.

## Quick start with Docker

Needs Docker with Compose v2.

```sh
docker compose up --build
```

Open <http://localhost:3000>. The page should say "Connected: the API and the database are running."

`docker compose down` stops the stack; add `-v` to delete the database as well. All ports are bound to 127.0.0.1, and MongoDB is on host port 27018 so it does not clash with a local MongoDB on 27017.

## Development

Needs Node 24 (see `.nvmrc`) and Docker for MongoDB.

```sh
corepack enable              # provides the pnpm version pinned in package.json
pnpm install
docker compose up -d mongo   # MongoDB on 127.0.0.1:27018
pnpm dev                     # web on 127.0.0.1:3000, API on 127.0.0.1:4000; both reload
```

Settings are optional: copy `.env.example` to `.env` to change them.

| Command                             | What it does                                         |
| ----------------------------------- | ---------------------------------------------------- |
| `pnpm dev`                          | Runs the web app and the API in watch mode           |
| `pnpm build`                        | Builds every package                                 |
| `pnpm test`                         | Unit tests (Vitest) in every package                 |
| `pnpm test:e2e`                     | End-to-end tests (Playwright); needs MongoDB running |
| `pnpm lint`                         | ESLint                                               |
| `pnpm typecheck`                    | TypeScript in every package                          |
| `pnpm format` / `pnpm format:check` | Prettier                                             |
| `pnpm check`                        | Format check, lint, type-check and unit tests        |

Before the first end-to-end run, install the browser: `pnpm --filter @tunnelma/web exec playwright install chromium`.

## Layout

```
apps/
  web/          Next.js (App Router): student app and researcher dashboard
  api/          Express: REST API (and WebSocket server later)
services/
  ml/           Python + FastAPI state-estimation models (Phase 4)
packages/
  shared/       Zod schemas and types shared by web and API
  tasks/        Programming tasks: YAML + Markdown with hidden tests
docs/
  adr/          Architecture decision records
  plans/        One plan per phase
```

The browser only talks to the web server, which forwards `/api/*` to the API ([ADR 0002](docs/adr/0002-same-origin-api.md)).

## Documentation

- [docs/CONVENTIONS.md](docs/CONVENTIONS.md): how to work on the code: stack, commands, coding and git rules
- [docs/PROGRESS.md](docs/PROGRESS.md): what is done, what is not and known issues
- [docs/REUSE_PLAN.md](docs/REUSE_PLAN.md): what is reused from earlier projects, and why
- [docs/adr/](docs/adr/README.md): architecture decisions

## Licence

[MIT](LICENSE) © Talha Bin Nayyar
