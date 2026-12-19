# Changelog

All notable changes to Tunnelma. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Tunnelma follows [semantic versioning](https://semver.org/) from 1.0.0. The event schema has its own version, given with each release ([CONTRIBUTING.md](CONTRIBUTING.md#versions)).

Versions before 1.0.0 were not tagged: each is a phase of the build plan as merged into `main`. [docs/PROGRESS.md](docs/PROGRESS.md) has the details of each.

## [1.0.0] - Unreleased

Phase 5: real-world readiness. Event schema 1.3.0, unchanged.

### Added

- A production stack in `deploy/`: Caddy with HTTPS, internal networks, MongoDB with its own users, secrets from files and a `setup.sh` that writes the settings once. Logs are JSON lines without tokens, codes, participant ids or addresses.
- Nightly backups encrypted with age and kept 14 days, and `restore.sh`, which applies withdrawals made after the backup again. CI deploys the stack, runs a study, backs it up, wipes it and restores it.
- Security headers on every page, rate limits, a list of every API route with who may call it, dependency and licence scans, a threat model and `SECURITY.md`.
- Accounts: researchers change their own password, and admins make, change, reset and deactivate accounts on an Accounts page.
- Finnish for everything participants see, chosen per study ([ADR 0021](docs/adr/0021-participant-language.md)).
- Accessibility: axe checks and a keyboard-only test in the end-to-end tests, a live region in the task view, Ctrl+M to let Tab leave the code editor, higher text contrast, and an accessibility statement template.
- A privacy and ethics pack (`docs/ethics/`): privacy notice and consent templates in English and Finnish, course and lab mode explained for ethics boards, and inputs for a data management plan and a DPIA.
- A load test (`pnpm load`) and its results for classes of 100 and 200 students ([docs/scale-test.md](docs/scale-test.md)); a short version runs in CI.
- A researcher guide ([docs/guide/](docs/guide/README.md)) with screenshots from the demo data, and a sample analysis notebook that CI runs on the demo export.
- Links and embedding from a course platform: `EMBED_ORIGINS` lets named platforms show participant pages in a frame, and lab studies with webcam or mouse features open in their own tab ([ADR 0022](docs/adr/0022-embedding.md)). [docs/integrations.md](docs/integrations.md) explores LTI 1.3, a Lab Streaming Layer bridge and runners for other languages.
- `CONTRIBUTING.md`, `CITATION.cff`, a code of conduct, issue templates and this changelog.

### Changed

- Studies have a `language`, and accounts can be told to choose a new password (migrations `2026-12-006-accounts` and `2026-12-007-study-language`). The export's `study.json` gives the language.
- The API keeps idle connections for 65 s, so the web server's forwarding never sends a request on a connection the API is closing; the load test lost two requests in 43,000 that way.
- Lookups by token, personal code and study link use their indexes.
- `restore.sh` returns once the API and the web app are healthy again.

## [0.4.0] - 2026-12-18

Phase 4: adaptive support and optional ML. Event schema 1.3.0.

### Added

- Generated hints from Gemini or any OpenAI-compatible server: a pinned prompt, a check that keeps solutions and code out of the reply, a scripted fallback, a token budget per study, and every request and reply logged (`llm.call`, `hints.csv`). Students see that a hint was written by AI ([ADR 0015](docs/adr/0015-generated-hints.md)).
- An ML service (`services/ml`) that estimates whether a student is struggling: `course-v1` from task-level events and `lab-v1` with webcam and mouse features, each with a model card, and the `estimated_state` support rule ([ADR 0016](docs/adr/0016-state-estimation.md)).
- In lab studies, with consent: webcam features computed in the browser, with no image leaving it, and mouse features (`signal.face`, `signal.mouse`; [ADR 0017](docs/adr/0017-webcam-and-mouse-features.md)).
- Commands to turn an export into training data and to train models, and a lab demo study (join code `CAMERA`).

## [0.3.0] - 2026-12-13

Phase 3: collaboration. Event schema 1.2.0.

### Added

- Group conditions of two to four students, formed from a waiting room or from teams the researcher makes, over one live connection per browser ([ADR 0013](docs/adr/0013-live-connection.md), [ADR 0014](docs/adr/0014-groups-and-attribution.md)).
- A shared editor with each member's cursor, shared runs and tasks, chat beside the task, and driver and navigator roles.
- Collaboration scripts run by the server: explain before a run and a turn-taking nudge, shown to students or only logged.
- Support rules that read the whole group, a Groups tab and group page, a Group lane on the timeline, and `groups.csv` and `group_members.csv` in the export.
- A pair-programming demo study (join code `TEAM22`).

## [0.2.0] - 2026-12-12

Phase 2: studies over time. Event schema 1.1.0.

### Added

- Conditions assigned in balanced blocks, at random or in advance; schedules of several sessions; and personal codes with which participants come back ([ADR 0008](docs/adr/0008-returning-participants.md)).
- A support engine with scripted hints, each showing why it appeared ([ADR 0009](docs/adr/0009-support-engine.md)).
- Questionnaires with scored subscales, with NASA-TLX and technology acceptance templates.
- Tasks and task sets that researchers write in the dashboard ([ADR 0010](docs/adr/0010-tasks-in-the-database.md)), and readable study links ([ADR 0012](docs/adr/0012-readable-links.md)).
- Withdrawal and retention with deletion, an audit log, data quality per session, and `session_summary.csv` with more files in the export.

### Changed

- The violet brand and the Google Sans typeface ([ADR 0011](docs/adr/0011-violet-brand-and-google-sans.md)).

## [0.1.0] - 2026-12-11

Phase 1: core research tool. Event schema 1.0.0.

### Added

- Students join with a study code, give consent and solve Python tasks in the Monaco editor; Python runs in the browser. Every action is logged on a session clock, uploaded in batches and deduplicated.
- Emotion check-ins on a timer and after failed runs.
- Researcher login with roles, study setup, a session timeline and event table, and an export of CSV and JSON files described by a generated data dictionary.
- Seven introductory Python tasks with hidden tests, and a demo study (join code `TRYME2`) with synthetic participants.
- The visual design: a light theme, the Tunnelma logo and a dark task view ([ADR 0006](docs/adr/0006-visual-design.md), [ADR 0007](docs/adr/0007-dark-task-view.md)).
