# Progress

## Step 0: Audit, reuse plan and scaffold

Status: built on branch `step-0-scaffold` on 2026-12-11, waiting for approval. The branch is not pushed yet.

### Done

- **0.1 Reuse plan** ([REUSE_PLAN.md](REUSE_PLAN.md)), approved. Decisions in §6: MIT licence with a single author; `page.state` and `clock.sync` event types join in Phase 1.
- **0.2 Scaffold:**
  - pnpm workspace with one version catalog, strict TypeScript, ESLint and Prettier ([ADR 0001](adr/0001-monorepo-and-tooling.md)).
  - `packages/shared`: Zod schemas for the health response and the API error shape.
  - `apps/api`: Express with `GET /api/health`, which pings MongoDB. Also a JSON 404, a central error handler, environment checks and a graceful shutdown.
  - `apps/web`: a hello page that shows whether the API and the database are reachable, through the same-origin `/api` proxy ([ADR 0002](adr/0002-same-origin-api.md)).
  - Tests: 13 unit tests (Vitest: shared 3, API 7, web 3) and 1 Playwright test that loads the page in Chromium and checks the connection and that the console has no errors.
  - Docker: production images for the API and the web app, and a compose stack with MongoDB 8, health checks and localhost-only ports ([ADR 0003](adr/0003-containers.md)).
  - CI (`.github/workflows/ci.yml`): format check, lint, type-check, unit tests, build and Playwright on every push and pull request, plus a job that builds and starts the Docker stack.
  - Placeholders for `services/ml` (Phase 4) and `packages/tasks` (Phase 1); README, ADRs 0001–0004.
  - Project conventions in [CONVENTIONS.md](CONVENTIONS.md): stack, commands, layout, coding rules, principles and git rules.

### Not done

- **CI is not green yet** because the branch has not been pushed. Locally the same steps pass, and the stack runs with Docker.
- No phase plans yet; `docs/plans/phase-1.md` comes next, after approval.

### Known issues

- Docker images are about 360–400 MB, mostly the Node base image.
- `API_INTERNAL_URL` is fixed when the web app is built; changing it needs a rebuild.
- Forwarding WebSocket connections through the web server is untested (relevant from Phase 3, see ADR 0002).
- TypeScript is pinned to 6.0 until typescript-eslint supports a newer version.
- A VS Code extension writes telemetry scripts into `.github/modernize/`. They are kept out of git, lint, format checks and the Docker build context.
