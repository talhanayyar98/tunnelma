# Progress

## UI refresh (between Phase 1 and Phase 2)

Status: built on branch `phase-1` on 2026-12-11; not pushed yet. Decisions in [ADR 0006](adr/0006-visual-design.md) and, for the task view, [ADR 0007](adr/0007-dark-task-view.md).

### Done

- **Theme:** light, in the "Focus indigo" palette (primary `#4F46E5`, accent `#F59E0B`, text `#0F172A`, background `#FFF7ED`). The old stylesheet followed the system's dark mode. The task view has a dark "focus" theme (see below). Styles are split into six files in `apps/web/src/styles/`; animations are CSS only and respect reduced motion.
- **Brand:** the Tunnelma logo (a tunnel with a warm light) in every header and as the tab icon.
- **Building blocks** (`apps/web/src/components/ui/`): icons, logo, header, dialogs and confirmation dialogs on `<dialog>`, toasts, alerts, a stepper, a copy button, spinners and centred message cards.
- **Participants:**
  - A home page with a hero, the principles and the connection status.
  - A stepper (study code, consent, tasks, done) on the join, consent and thank-you pages.
  - The task view is dark, as are the loading, error and finishing states around it:
    - A header with the study, a stepper of the tasks, the save state, the participant code and Finish. Solved tasks are filled green and keep their number, with a small tick; the current one is filled in the brand gradient.
    - The task brief has the step count, the difficulty, a large title and a styled description. "Previous task" is an outline button and "Next task" a filled one.
    - The editor looks like a desktop code editor: a file tab, a breadcrumb, a green Run button, a dark theme, a minimap where there is room and a status bar with the Python state and the cursor position.
    - Under the editor, the test results (a summary, a bar with one segment per test and the list) sit beside a terminal with the program's output and how long the run took. On a narrow editor they stack.
  - Finishing asks in a dialog that shows the progress so far. Closing or reloading the tab while the session runs asks first.
  - "What's being recorded" opens a dialog.
  - The thank-you page has a short confetti burst and a button that copies the participant code.
  - The check-in card has a gradient edge. Its options get a turning gradient border on hover and keyboard focus, the same for every option. The 1–9 sliders show their ends under the track and a mark per step, and stay dim until set. The wording, answers, order and 700 ms guard are unchanged, and a thin bar shows the guard filling up. A slider clicked at its starting point now counts as set.
- **Researchers:**
  - The header shows who is logged in. The account menu has the name, role, email and Log out, which asks first.
  - The studies list has totals, status pills and an empty state.
  - The new-study page picks the mode from two cards.
  - The study editor is split into cards. It asks before a new join code, opening a study (which fixes its mode), closing a study and throwing away edits, and before closing the tab with unsaved edits. Saving shows a toast, and the join code and link can be copied.
  - The sessions list and session view have breadcrumbs, status pills and progress bars, with the timeline and event table in cards.
- **Tests:**
  - 281 unit tests: web 108, with 4 new tests for avatar initials.
  - 3 Playwright tests. The new one checks the account menu and that logging out can be cancelled and confirmed. The Phase 1 flow test now goes through the finish dialog.

### Not done

- No dark theme outside the task view.
- Markdown tables in task prompts show as plain text (in `py-conditionals`): the renderer has no table support. Adding `remark-gfm` would fix it.

### Known issues

- In-app navigation away from unsaved study edits is not asked about; only closing or reloading the tab is.
- While a dialog is open in the task view, a check-in card that appears cannot be answered until the dialog closes, and it expires as usual.

## Phase 1: Core research tool

Status: built on branch `phase-1` on 2026-12-11 and awaiting review; not pushed yet. Plan approved on 2026-12-11 ([plans/phase-1.md](plans/phase-1.md)).

### Done

- **Shared schemas** (`packages/shared`):
  - Zod schemas for ids, entities, API requests and responses, check-in settings, the consent template and the "what's being recorded" text.
  - Event schema 1.0.0 with 14 event types.
  - [DATA_DICTIONARY.md](DATA_DICTIONARY.md) is generated from the schemas (`pnpm dictionary`). CI fails if it is out of date, and the export's CSV columns come from the same code.
- **Tasks** (`packages/tasks`):
  - 7 introductory Python tasks: variables, conditionals, loops, functions, lists, strings and debugging.
  - A loader that gives each task a content-hash version.
  - The Python test harness. A test runs every solution and every starter code under Pyodide.
- **API:**
  - Researcher login: scrypt passwords, server-side logins in an httpOnly cookie, the roles admin, researcher and viewer, an attempt limit, and cross-site requests rejected ([ADR 0005](adr/0005-researcher-auth.md)).
  - Studies:
    - create and edit;
    - consent texts only ever appended as new versions;
    - a join code that can be regenerated;
    - task order and check-in settings.
  - Joining and consent, sessions, and event ingestion. Each event is checked on its own, duplicates are dropped by `eventId`, ids must match the participant's token, and `signal.*` is rejected.
  - Session lists with counts, the events of a session, and the study export as a streamed zip.
  - Sessions with no events for 2 hours (`SESSION_TIMEOUT_MINUTES`) are ended with reason `timeout`.
  - `create-researcher`, a command that makes accounts.
- **Student side:**
  - Join and consent pages: nothing pre-ticked, and a "save a copy" link.
  - The task view: Markdown prompt, the Monaco editor, run, output and tests, task navigation, the "what's being recorded" panel, finishing, and a thank-you page with the participant code.
  - Python runs in a Web Worker with a 5 s limit.
  - The event logger:
    - a session clock that continues across reloads, and clock sync with the server;
    - an IndexedDB queue with batched uploads, retry and backoff;
    - unsent events saved when the page is hidden.
  - The check-in card, with timer, failed-run and idle-after-error triggers, and a 700 ms guard before buttons respond.
  - One tab at a time per participant. Drafts survive a reload.
- **Researcher side:**
  - Login, and the list of studies.
  - Creating and editing studies.
  - Per study: the sessions list and the export download.
  - Per session: a zoomable timeline (lanes for tasks, typing, runs, check-ins and the page) and a filterable event table.
- **Seed (`pnpm seed`):**
  - An admin account and the demo study "Demo: introductory Python": join code `TRYME2`, course mode, all 7 tasks, check-in sliders on.
  - 12 synthetic participants, one session each. A seeded hidden state drives each session: a profile (fluent, steady or struggling) and a strain level that rises with failed runs.
  - The simulated code really runs through the task harness, so runs, errors and test results match the snapshots.
  - Every session ending appears: finished, left, and timed out after closing the tab. One session has a reload, one an offline gap, and one a device clock that is 93 s off.
  - Everything is marked `synthetic: true`. `--reset` makes the demo again and `--remove` deletes it.
- **Tests:**
  - 277 unit and integration tests: shared 86, tasks 24, API 63, web 104.
  - 2 Playwright tests. One covers the whole "done when" flow on its own database (`tunnelma_e2e`):
    1. A student joins `TRYME2`, answers a check-in after three failed runs, solves a task and finishes.
    2. A researcher finds the session, checks the timeline lanes and the event table.
    3. The researcher downloads the export. The test checks every CSV header against the data dictionary and finds the check-in answer under the participant's pseudonymous id.
  - Both Playwright tests pass with the dev servers and with production builds, as CI runs them.

### Changes from the plan

- The demo join code is `TRYME2`, not `DEMO01`: join codes leave out 0, 1, I, L and O, which are easy to confuse.
- The export streams the zip instead of building it in memory, so plan risk 5 (export size) no longer applies.
- Sessions record `lastSeenAt`. That is what makes the timeout sweep possible, and it is how a closed tab ends up as `timeout`.
- Starter code is a file of its own, `starter.py`, instead of a field in `task.yaml`.
- The Python worker is a plain module in `apps/web/public/runner/`, not bundled. Pyodide only runs in module workers, and Turbopack bundles workers as classic ones.
- Monaco is used directly (its ESM build) without `@monaco-editor/react`, which loads Monaco's deprecated AMD build.
- Added dependency `react-markdown` (MIT) for task prompts and the consent text, with raw HTML switched off.
- Researcher logins are stored in a collection named `logins`; the plan called it `researcherSessions`.
- `editor.idle` "end" is also logged when the participant leaves the task, not only when editing resumes; the dictionary says so.
- A `page.state` event is logged when a page loads, so every session starts with a known visibility.
- `newId()` takes an optional time, so seeded events get ids that match their own time.
- The seed's admin account is not marked synthetic, and `--reset` keeps it: accounts are not research data, and real studies may name it as their creator.
- `--reset` and `--remove` delete everything inside the demo study, including sessions of people who tried it with its code. The demo's consent text says that this data is not kept.
- The end-to-end test gets its check-in from three failed runs (the demo study's setting) instead of a short timer, which keeps it fast.
- The end-to-end tests start their own servers and do not reuse running ones, because `pnpm dev` uses the dev database. Next.js allows only one dev server per app folder, so stop `pnpm dev` before `pnpm test:e2e`.

### Not done

- Nothing planned for Phase 1 is left open.

### Known issues

- Hidden tests run in the browser, so a determined student can read them in the network panel (plan question 3, accepted for now).
- After a session ends by timeout, the participant's next visit starts a new session with fresh drafts.
- The seed's check-in rules are a copy of the web app's scheduler (`apps/web/src/lib/checkins/scheduler.ts`). A change to one needs the same change in the other.
- In Playwright's "Desktop Chrome" profile the browser reports Windows, so the editor's run shortcut is Ctrl+Enter even on a Mac host. The end-to-end test presses Control for that reason. Real browsers on a Mac get Cmd+Enter.

## Step 0: Audit, reuse plan and scaffold

Status: built on branch `step-0-scaffold` on 2026-12-11. CI passes on GitHub (both jobs).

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

- Nothing: Step 0 is complete and merged into `main`.

### Known issues

- Docker images are about 360–400 MB, mostly the Node base image.
- `API_INTERNAL_URL` is fixed when the web app is built; changing it needs a rebuild.
- Forwarding WebSocket connections through the web server is untested (relevant from Phase 3, see ADR 0002).
- TypeScript is pinned to 6.0 until typescript-eslint supports a newer version.
- A VS Code extension writes telemetry scripts into `.github/modernize/`. They are kept out of git, lint, format checks and the Docker build context.
