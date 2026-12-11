# Tunnelma

An open research platform for studying emotions in collaborative programming.

Students solve programming tasks, alone or in pairs, in a browser-based code editor. Tunnelma records coding activity, short emotion check-ins, collaboration and, in lab studies with consent, webcam and mouse features on one synchronized timeline. Researchers create studies, watch sessions and export clean, documented datasets.

> **Status: Phase 1 (core research tool) is built and awaiting review, with a refreshed interface.** Students join with a code, give consent, solve Python tasks in the browser and answer emotion check-ins; researchers manage studies, see each session on a timeline and download a documented export. See [docs/PROGRESS.md](docs/PROGRESS.md).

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

To log in as a researcher you need an account: run `pnpm seed` or `create-researcher` (below) from a checkout. They use the same database as the Docker stack.

## Development

Needs Node 24 (see `.nvmrc`) and Docker for MongoDB.

```sh
corepack enable              # provides the pnpm version pinned in package.json
pnpm install
docker compose up -d mongo   # MongoDB on 127.0.0.1:27018
pnpm dev                     # web on 127.0.0.1:3000, API on 127.0.0.1:4000; both reload
```

Settings are optional: copy `.env.example` to `.env` to change them.

### Try it

```sh
pnpm seed                    # admin account + demo study with 12 made-up sessions
```

`pnpm seed` creates the account `admin@example.org` and prints its password once (set `RESEARCHER_PASSWORD` to choose it). Then:

- **Researcher:** open <http://localhost:3000/researcher>, log in, and open "Demo: introductory Python" to see its sessions, each session's timeline, and the export.
- **Student:** open <http://localhost:3000/join> and enter the code `TRYME2`. Fail a run three times within two minutes to see a check-in. Your session then appears in the demo study.

The demo data is marked synthetic. `pnpm seed --reset` makes it again and `pnpm seed --remove` deletes it; both also delete sessions people made in the demo study, and neither touches other studies or accounts.

Other accounts: `pnpm --filter @tunnelma/api create-researcher --email ana@example.org --name Ana --role researcher` (roles: `admin`, `researcher`, `viewer`). There is no sign-up page.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Runs the web app and the API in watch mode |
| `pnpm seed` | Adds the demo data (`--reset` makes it again, `--remove` deletes it) |
| `pnpm build` | Builds every package |
| `pnpm test` | Unit tests (Vitest) in every package |
| `pnpm test:e2e` | End-to-end tests (Playwright); needs MongoDB, and `pnpm dev` stopped |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript in every package |
| `pnpm dictionary` | Regenerates `docs/DATA_DICTIONARY.md` from the schemas |
| `pnpm format` / `pnpm format:check` | Prettier |
| `pnpm check` | Format check, lint, type-check, data dictionary check and unit tests |

The end-to-end tests start their own servers on the database `tunnelma_e2e`, so they never touch dev data. They refuse to run while `pnpm dev` holds ports 3000 and 4000. Before the first run, install the browser: `pnpm --filter @tunnelma/web exec playwright install chromium`.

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
- [docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md): every event and export column, generated from the schemas
- [docs/REUSE_PLAN.md](docs/REUSE_PLAN.md): what is reused from earlier projects, and why
- [docs/adr/](docs/adr/README.md): architecture decisions

## Licence

[MIT](LICENSE) © Talha Bin Nayyar
