# Phase 1 plan: core research tool

Goal (BUILD_SPEC §7): a student joins with a code, gives consent, solves a task and answers check-ins; a researcher logs in, sees that session on a timeline and downloads an export that matches the data dictionary. One Playwright test covers the whole flow.

The data model below is the part to check most carefully: after Phase 1, changes to it need your approval.

## 1. What gets built

### Student side

1. **Join:** enter a study code → consent screen (plain language, versioned) → start. The consent form follows the kit's rules: nothing pre-ticked, a "save a copy" link, and signal options only for signals the study enables (none in Phase 1; webcam and mouse arrive in Phase 4, lab mode only).
2. **Task view:** task text (Markdown) on the left; Monaco editor, Run button, output and test results on the right; "task 2 of 7" progress and next/previous buttons.
3. **Code runner:** a `CodeRunner` interface with one implementation, Python through Pyodide in a Web Worker. The Run button runs the code, then the hidden tests. On timeout (default 5 s) the worker is stopped and restarted. Pyodide and Monaco are served from our own server, not a CDN, so no third party sees participants' requests.
4. **Event logging:** every event goes into an IndexedDB queue and is sent in batches (every ~2 s or 50 events) with retry and backoff. Unsent events are written to `sessionStorage` when the page is hidden and merged back after a reload. The clock is synced with the server; `clientMono`, `clockOffsetMs` and UUIDv7 ids are set on the client. Most of this is adapted from the study kit (reuse plan §3.3).
5. **Check-ins:** a small card that doesn't block the editor: _"How are you feeling right now?"_ with one click (engaged/focused, confused, frustrated, bored, curious, neutral). It appears on a timer (every 5 min of task time) and on events (3 failed runs within 2 min; 90 s idle after an error), with a minimum gap of 2 min between check-ins. Answers count only after 700 ms, so a click aimed at the editor is not taken as an answer. An unanswered card closes after 60 s. Valence/arousal sliders are available but off by default. All of this is set per study.
6. **"What's being recorded":** a link in the corner opens a panel that lists what is and isn't recorded, using the same text as the consent screen.
7. **End:** a "finish" button ends the session and shows a thank-you page. The post-session questionnaire and withdrawal come in Phase 2.

### Researcher side

1. **Login** with email and password (see question 1). There is no public sign-up: the seed script or a command creates accounts.
2. **Studies:** list, create and edit: title, description, mode (`course | lab`), status (`draft | active | closed`), consent text (saving a changed text creates a new version), check-in settings, and the task set (pick and order tasks). Each study gets one default condition (support `none`). A join code is generated and can be regenerated. Students can join only while the study is `active`.
3. **Sessions:** a list per study (participant code, start, duration, tasks solved, check-ins answered, synthetic or not).
4. **Timeline:** one session, zoomable, with lanes for code edits, runs and test results, check-ins, and page state (hidden tab and offline shown as shaded gaps). Adapted from the kit's timeline.
5. **Export:** one zip per study containing `events.jsonl`; one CSV per event type with the payload flattened into columns; `participants.csv`, `sessions.csv`, `conditions.csv`, `consents.csv` and `tasks.csv`; `DATA_DICTIONARY.md`; and a `README.txt` with the export time and schema version. Exports contain only pseudonymous IDs. Zip entry times are fixed, so the timezone doesn't leak.

### Shared and supporting

- **Zod schemas** in `packages/shared` for every entity, API request and event. The API validates every request with them, and the client validates events before queueing them.
- **Data dictionary** `docs/DATA_DICTIONARY.md`, generated from the Zod schemas by `pnpm dictionary`. CI fails if it is out of date, and the export's CSV columns come from the same code, so they can't drift apart.
- **Tasks:** 7 introductory Python tasks in `packages/tasks` (variables, conditionals, loops, functions, lists, strings, one debugging task). Each is a folder with `task.yaml` (id, title, difficulty, tags, starter code), `prompt.md`, `tests.py` (hidden tests) and `solution.py` (never sent to the browser). A CI test runs every solution against its tests under Pyodide in Node, so a broken task can't ship.
- **Seed script** `pnpm seed`: an admin account, a demo study (join code `DEMO01`, course mode, all 7 tasks) and 12 synthetic participants with one session each. A seeded random generator drives a hidden state (for example, struggling or fluent) that shapes their edits, runs, errors and check-in answers. Everything it creates is marked `synthetic: true`, and `pnpm seed --reset` removes only synthetic data.

## 2. Data model (MongoDB)

All ids are UUIDv7 strings, which sort by time and read the same in exports. Every entity and event created by the seed script carries `synthetic: true`.

| Collection | Fields | Notes |
| --- | --- | --- |
| `researchers` | `email` (unique), `name`, `role` (`admin \| researcher \| viewer`), `passwordHash`, `createdAt`, `disabledAt?` | `viewer` can look but not edit or export. |
| `researcherSessions` | `_id` = SHA-256 of the cookie token, `researcherId`, `createdAt`, `expiresAt` | A TTL index removes expired logins. |
| `studies` | `title`, `description`, `mode`, `status`, `joinCode` (unique), `signals` (`{ mouse, face }`, both false in P1), `consentVersions[]` (`version`, `text`, `sha256`, `publishedAt`), `checkins` (items, interval, minimum gap, triggers, expiry, sliders), `taskIds[]`, `retentionDays?`, `createdBy`, timestamps | Consent versions are only ever appended. `retentionDays` is stored now and used in Phase 2. |
| `conditions` | `studyId`, `name`, `support` (`{ type: 'none' }` in P1), `groupSize` (1), `collaborationScript?` | One per study in P1; Phase 2 adds more. |
| `participants` | `studyId`, `code` (P001…, from a per-study counter), `conditionId`, `tokenHash`, `createdAt`, `isTest`, `withdrawnAt?` | No names or emails. The browser keeps the token; the server stores only its hash. |
| `consents` | `studyId`, `participantId`, `version`, `sha256`, `choices` (one per enabled signal), `givenAt`, `withdrawnAt?` | The hash proves which exact text was shown. |
| `sessions` | `studyId`, `participantId`, `conditionId`, `groupId?`, `index` (1 in P1), `status` (`active \| ended`), `startedAt`, `endedAt?`, `endReason?`, `tasks[]` (`id`, `version`), `client` (browser, OS, viewport, timezone offset) | `index` is ready for multi-session studies in Phase 2. The full user-agent string is not stored. |
| `events` | The event envelope below, plus `serverTs` and `synthetic` | `_id` = `eventId`, so a duplicate insert is ignored: that is the dedupe. Indexed by session and time, and by study and type. |
| `counters` | `_id` (`participants:<studyId>`), `seq` | Atomic `$inc`. |

Tasks are not in the database. They are files with a version (a content hash), and each session records which version it used.

### Event envelope and Phase 1 event types

The envelope is the one in BUILD_SPEC §5.2: `eventId`, `schemaVersion` (`1.0.0`), `studyId`, `sessionId`, `participantId`, `groupId?`, `type`, `clientTs`, `clientMono`, `serverTs`, `clockOffsetMs?`, `payload`. The payload is typed per event type.

| Type | Payload | Notes |
| --- | --- | --- |
| `session.start` / `session.end` | session index and task list / reason (`finished`, `left`) |  |
| `task.open` | `taskId`, `taskVersion`, position | **new**: shows when the student switched tasks |
| `code.edit` | `taskId`, `changes[]` (`offset`, `deleted`, `inserted`), `docVersion` | Changes are grouped per second of typing. There is no per-keystroke timing, because keystroke timing is a behavioural biometric. |
| `code.snapshot` | `taskId`, `code`, `reason` (`open`, `interval`, `run`) | **new**: full code every 30 s (if changed) and on every run, as the spec asks |
| `code.run` | `taskId`, `runId`, `status` (`ok`, `error`, `timeout`), `durationMs`, `stdout`, `stderr` (each cut at 4 KB, with a flag) |  |
| `code.error` | `taskId`, `runId`, `errorType`, `message`, `line?` |  |
| `test.result` | `taskId`, `runId`, `passed`, `total`, `tests[]` (`name`, `passed`, `message?`) |  |
| `editor.focus` | `focused` |  |
| `editor.idle` | `state` (`start`, `end`), `idleMs` | Idle means 30 s without an edit. |
| `checkin.shown` | `checkinId`, `trigger` (`timer`, `failed_runs`, `idle_after_error`), `reason` | **new**: records why a check-in appeared, even if it is never answered |
| `checkin.response` | `checkinId`, `outcome` (`answered`, `dismissed`, `expired`), `itemId?`, `valence?`, `arousal?`, `rtMs` |  |
| `page.state` | `state` (visible, hidden, focus, blur, online, offline, pagehide, pageshow, freeze, resume) | approved in Step 0 |
| `clock.sync` | `readings[]` (`offsetMs`, `rttMs`), `estimateMs` | approved in Step 0 |

`hint.*`, `chat.message`, `questionnaire.response` and `signal.*` get their payload schemas in the phases that use them, as minor schema-version bumps.

**Ingestion rules:**

- Each event is validated on its own.
- Ids must match the participant's token and one of their sessions.
- `signal.*` is rejected in `course` mode and without consent. The rule and its unit test come in P1; the signals themselves come in P4.
- The response lists which events were accepted, duplicates or rejected. The client retries only on network errors and 408/425/429/5xx responses.

## 3. API (all under `/api`, validated with Zod, errors in the `ApiError` shape)

| Who | Endpoints |
| --- | --- |
| Anyone | `GET /health`, `GET /time` (for clock sync) |
| Student | `GET /join/:code` (public study info and consent text), `POST /participants` (join and consent; returns the token), `POST /sessions`, `POST /sessions/:id/end`, `POST /events` |
| Researcher | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `GET/POST /studies`, `GET/PATCH /studies/:id`, `POST /studies/:id/join-code`, `GET /tasks`, `GET /studies/:id/sessions`, `GET /sessions/:id/events`, `GET /studies/:id/export` |

## 4. Files (main additions)

```
packages/shared/src/      ids.ts, events/ (envelope + one file per event family), entities/, api/, checkins.ts,
                          consent.ts, disclosure.ts, tasks.ts, dictionary/ (flattening + Markdown generator)
packages/tasks/           <task-id>/{task.yaml,prompt.md,tests.py,solution.py}, src/load.ts, scripts/build.ts
apps/api/src/             routes/ (auth, studies, join, participants, sessions, events, time, tasks, export),
                          services/ (auth, consent, participants, sessions, ingest, export/{encode,zip,tables}),
                          middleware/ (researcher auth, participant auth, origin check), db/ (collections, indexes)
apps/api/scripts/         seed/ (generator + CLI), create-researcher.ts
apps/web/src/app/         join/, study/[studyId]/, researcher/ (login, studies, sessions/[id])
apps/web/src/lib/         logger/ (clock, clock-sync, queue, uploader, lifecycle, guard, page-events),
                          runner/ (CodeRunner, pyodide worker, harness), checkins/scheduler.ts, api.ts
apps/web/src/components/  editor/, checkin/, consent/, timeline/, ui/
apps/web/scripts/         copy-assets.mjs (Pyodide files into public/, git-ignored)
docs/                     DATA_DICTIONARY.md (generated), adr/0005-researcher-auth.md
```

New dependencies (each checked against pnpm's release-age rule): `monaco-editor` and `@monaco-editor/react` (MIT), `pyodide` (MPL-2.0, shipped unchanged), `uuid` (MIT), `yaml` (ISC), `fflate` (MIT), and `fake-indexeddb` (Apache-2.0, tests only).

## 5. Tests

- **Unit:** event schemas; logger (queue, batching, retry rules, clock-sync estimate, spill and merge, payload guard); check-in scheduler (fake time); runner harness; CSV/JSONL encoding; dictionary generation; ingestion rules (dedupe, id checks, `signal.*` rejection); password hashing and roles.
- **Task check:** every task's solution passes its tests under Pyodide in Node, and the starter code does not.
- **API integration:** real MongoDB (the compose service, a separate database per test file). CI already runs MongoDB.
- **End-to-end (the "done when"):**
  1. Join with `DEMO01`, give consent, and solve a task in Monaco until the tests pass.
  2. Answer a check-in. The test study uses a short interval.
  3. Log in as a researcher, open the session and check that the timeline shows those events.
  4. Download the export, unzip it, and check every CSV column against the data dictionary.
- **Separate test database:** end-to-end tests use `tunnelma_e2e`, so they never touch dev data.

## 6. Order of work (each step is one or more small commits)

1. Shared schemas, ids and the dictionary generator.
2. Task format and the 7 tasks, with the Pyodide check.
3. API: database setup, researcher auth, studies, join/consent/sessions, `/time`, event ingestion, export.
4. Web, student side: join and consent, task view, runner, logger, check-ins, "what's being recorded".
5. Web, researcher side: login, studies, sessions, timeline, export button.
6. Seed script with synthetic sessions.
7. End-to-end test, the generated `DATA_DICTIONARY.md`, README, PROGRESS; then stop for your review.

## 7. Risks

1. **Pyodide is ~10 MB on first load.** It is fetched while the student reads the consent screen and then cached. Slow school networks will still notice it the first time.
2. **Infinite loops** stop the worker; restarting it takes ~2–3 s, and the output says the time limit was reached.
3. **Hidden tests run in the browser**, so a determined student could read them in the network tab (see question 3).
4. **Monaco with Turbopack:** Monaco's web workers need bundler support. If Turbopack can't handle them, the web app builds with webpack instead.
5. **Export size:** the zip is built in memory, which is fine for pilot-sized studies. Streaming waits for the Phase 5 load test.
6. **Two tabs on one session:** the kit's single-writer check stops the second tab from sending duplicate or conflicting events.
7. **Security basics only:** hashed passwords, httpOnly cookies, origin checks on state-changing requests, a login attempt limit. Full hardening is Phase 5.

## 8. Questions for you

1. **Researcher authentication** (the spec says to ask). My recommendation:
   - Email and password, hashed with scrypt from Node's built-in crypto.
   - The server keeps login sessions in MongoDB and identifies them with an httpOnly, SameSite=Lax cookie. This works because the browser talks to one origin (ADR 0002).
   - No public sign-up: an admin creates accounts. University single sign-on (OIDC, for example HAKA) can be added in Phase 5 without changing the rest.
   - This needs no outside service and works on a university server.
   - The alternative is an auth library such as Auth.js or better-auth. It brings more features, but adds a dependency built mainly around Next.js, while our auth lives in Express.
2. **Three new event types:** `task.open`, `code.snapshot` and `checkin.shown`. Plus the choice not to record per-keystroke timing in `code.edit`. OK?
3. **Hidden tests in the browser:** acceptable for research tasks? They are not exams. If not, the server can grade instead, but that needs a server-side Python sandbox, which is much more work.
4. **Check-in defaults:** a 2-minute minimum gap, cards close after 60 s, sliders off. OK, or different values?
