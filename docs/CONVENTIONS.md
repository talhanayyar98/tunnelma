# Tunnelma: project conventions

Tunnelma is an open research platform for studying emotions in collaborative programming. The full brief is `BUILD_SPEC.md` (kept locally, not committed); read it before starting a phase.

## How to work

- Work phase by phase (BUILD_SPEC §7). Do not start a phase until the previous one is approved.
- Plan first: write `docs/plans/phase-N.md` (what will be built, files, risks, open questions) and wait for approval.
- After each phase: run all tests; update `docs/PROGRESS.md` (done / not done / known issues), `README.md` and the data dictionary; give a short summary and how to try it locally. Then stop.
- Ask before decisions that are hard to undo (data model changes after Phase 1, the auth approach, hosting) and whenever the spec is ambiguous.
- Build only what the current phase needs.
- Record each major decision as an ADR in `docs/adr/`.

## Principles

1. Works fully without a camera. Coding events and self-reports are the core; webcam signals are optional.
2. Two modes. `course`: biometric modules are not loaded at all and the API rejects biometric events. `lab`: webcam and mouse signals only where the study enables them and the participant consented.
3. No raw video ever leaves the browser, only computed features.
4. Pseudonymous by design. Participants join with a study code and never enter a name or email; exports use pseudonymous IDs.
5. Transparent support. Every hint or prompt shows why it appeared and is logged with its trigger.
6. Research-grade data. Every event is timestamped, versioned, attributable, deduplicated and documented in the data dictionary.
7. Keep it simple. No speculative features.

## Stack

- pnpm 12 workspaces (through corepack), Node 24, TypeScript 6.0 in strict mode.
- `apps/web`: Next.js 16 (App Router) and React 19.
- `apps/api`: Express 5, the MongoDB driver 7, environment checked with Zod; bundled with esbuild.
- `packages/shared`: Zod 4 schemas and their types, the single source of truth for API contracts and events.
- Tests: Vitest (unit), Playwright (end-to-end), pytest (`services/ml`, Phase 4).
- Docker compose: MongoDB 8 on 127.0.0.1:27018, API on :4000, web on :3000.

## Commands

```sh
pnpm install
docker compose up -d mongo   # MongoDB for development and e2e tests
pnpm dev                     # web and API in watch mode
pnpm check                   # format check, lint, type-check, unit tests
pnpm test:e2e                # Playwright (needs MongoDB)
pnpm build
docker compose up --build    # the whole stack from production images
pnpm load                    # load test against a running stack (docs/scale-test.md)
```

Run `pnpm check` before every commit, and `pnpm test:e2e` after changes to the UI or the API.

## Layout

```
apps/web/          Next.js app; e2e tests in apps/web/e2e
apps/api/          Express API
packages/shared/   Zod schemas and types
packages/tasks/    Task content (YAML + Markdown, hidden tests)
services/ml/       Python ML service (Phase 4)
docs/              REUSE_PLAN.md, PROGRESS.md, plans/, adr/
reference/         Earlier projects: read-only and git-ignored
```

## Coding rules

- Strict TypeScript: no `any`, use `import type` for types, give exported functions explicit return types.
- Validate every input at the boundary with schemas from `packages/shared`. API errors use the `ApiError` shape `{ error: { code, message, details? } }`.
- Internal packages export TypeScript source; relative imports have no file extension.
- Pass dependencies in (as `createApp(deps)` does), so tests can replace them. Unit tests sit next to the code as `*.test.ts`.
- Dependency versions live only in the catalog in `pnpm-workspace.yaml`, used as `catalog:`. If a version is too new for pnpm's release-age check, pin the previous release; do not add exemptions.
- No secrets in code. Settings come from the environment and are documented in `.env.example`.
- Servers bind to 127.0.0.1 by default; Docker publishes ports on 127.0.0.1 only.
- The browser calls only the same-origin `/api`, which the web server forwards to the API (ADR 0002).

## The `reference/` folder

- It holds earlier projects and is read-only. Never modify it, never import from it at runtime and never copy secrets or `.env` files from it. Copy and adapt code into the new structure instead (see `docs/REUSE_PLAN.md`).
- It contains real participant data. Never open or copy the tutor's `db-backups/`, `exports/`, `ml-service/runs/` or `ml-service/ab-reports/`, or any `.env` file.
- Keep it out of git, the Docker build context and every tool config.
- A local MongoDB on port 27017 may hold real data. Leave it alone; Tunnelma uses port 27018.

## Git

- Commit in small, meaningful steps with clear messages. Stage specific files, never everything at once.
- Talha Bin Nayyar is the only author. Never mention AI assistants or tools in commit messages, trailers, author lists, comments or docs, and never add co-author trailers.
- Do not push without asking. `BUILD_SPEC.md` stays uncommitted.
