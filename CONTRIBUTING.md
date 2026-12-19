# Contributing

Bug reports, questions and pull requests are welcome. For anything bigger than a fix, open an issue first, so we agree on the direction before you spend time on it. To run Tunnelma for a study rather than change it, start with the [researcher guide](docs/guide/README.md).

## Set up

You need Node 24 (see `.nvmrc`), pnpm 12 (`corepack enable`), Docker for MongoDB, and [uv](https://docs.astral.sh/uv/) for the ML service and the sample notebook.

```sh
pnpm install
docker compose up -d mongo                 # MongoDB on 127.0.0.1:27018
RESEARCHER_PASSWORD=choose-one pnpm seed   # demo studies and admin@example.org
pnpm dev                                   # web on :3000, API on :4000
pnpm check                                 # format check, lint, type-check, unit tests
pnpm test:e2e                              # Playwright; starts its own servers
```

Settings come from the environment; `.env.example` documents every one. Never commit a `.env` file, and never put real participants' data in an issue, a test or a commit.

Run `pnpm check` before every commit, and `pnpm test:e2e` after changes to the UI or the API. `services/ml` has its own checks: `uv run ruff check .`, `uv run ruff format --check .` and `uv run pytest`, in that folder.

## What matters here

- **Works without a camera.** Coding events and self-reports are the core; webcam and mouse features are optional.
- **Course studies stay non-biometric.** In course mode the biometric code is not loaded at all and the API rejects biometric events. Changes that blur this are not accepted.
- **No video leaves the browser**, only computed features.
- **Pseudonymous by design.** Participants never enter a name or an email, and exports use pseudonymous ids.
- **Transparent support.** Every hint or prompt shows why it appeared and is logged with its trigger.
- **Research-grade data.** Every event is timestamped, versioned, attributable, deduplicated and described in the data dictionary.
- **New dependencies need a reason**, and a permissive licence: CI checks. Versions live only in the catalog in `pnpm-workspace.yaml`.

## Code

- TypeScript in strict mode: no `any`, `import type` for types, explicit return types on exported functions.
- Every input is checked at the boundary with the Zod schemas in `packages/shared`, the single source of the API's and the events' shapes. API errors have the shape `{ error: { code, message, details? } }`.
- Unit tests sit next to the code as `*.test.ts`; end-to-end tests are in `apps/web/e2e`.
- Decisions that are hard to undo get an ADR in [docs/adr/](docs/adr/README.md).
- Small commits, each with a message that says what changed and why.

## Changing the data

- **Events:** their schemas are in `packages/shared/src/events/`. After a change, bump `SCHEMA_VERSION` (see below) and run `pnpm dictionary`, which writes [docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md) from the schemas; CI fails if it is out of date.
- **Stored data:** a change to what the database holds needs a migration in `apps/api/src/db/migrations.ts` that can run twice without harm.
- **The export:** its columns come from the same schemas, so new fields appear in the data dictionary and the export together.

## Versions

**Tunnelma** follows [semantic versioning](https://semver.org/) from 1.0.0. Releases are git tags (`v1.0.0`), listed in [CHANGELOG.md](CHANGELOG.md).

- A **major** version needs something from the people who run it: a manual step when upgrading, a setting removed or renamed, or a new major version of the event schema.
- A **minor** version adds features; upgrading needs only the usual rebuild, and migrations run by themselves.
- A **patch** fixes bugs.

**The event schema** has its own version, `SCHEMA_VERSION` in `packages/shared/src/events/envelope.ts`. Every event carries the version it was recorded under (`schemaVersion`), and the data dictionary in each export gives the current one, so a study that ran across an upgrade can be read event by event.

- **Minor** (1.3.0 to 1.4.0): new event types, and new optional fields. Analyses written for an earlier minor version keep working.
- **Major** (1.x to 2.0.0): removing or renaming an event type or a field, changing a field's type, unit or meaning, or making an optional field required. It comes with a major version of Tunnelma and a note in the changelog on reading older data.
- **Patch** (1.3.0 to 1.3.1): corrections to descriptions that change no data.

## Describe your change

Add a line to the unreleased version at the top of [CHANGELOG.md](CHANGELOG.md) for anything that people who run Tunnelma or analyse its data would notice.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). By taking part, you agree to it.
