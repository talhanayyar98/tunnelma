# Phase 2 plan: studies over time

Goal (BUILD_SPEC §7): a researcher creates a task with tests and scripted hints in the dashboard without touching code, puts it in a task set, and runs a 2-condition, 3-session study with test participants. Both conditions get the same task set, each participant's sessions are linked, every session records its task versions, and the export lets the conditions be compared. One Playwright test covers that flow.

Phase 1 is merged into `main` (PRs #2 and #3). This plan changes the Phase 1 data model in several places. §2 lists every change, and they need your approval before work starts. The open questions are in §8.

## 1. What gets built

### Researcher side

1. **Task library** (new page "Tasks"):
   - A list with search, tags, difficulty, status (active or archived) and the studies that use each task.
   - **Editor:** title, description (Markdown with live preview), language (Python only for now), difficulty, tags, starter code, hidden tests, optional example tests that students can see, an ordered list of scripted hints and a reference solution. Code fields use Monaco.
   - **Test this task:** runs the reference solution against all tests in the browser runner and expects every test to pass. It also runs the starter code and expects at least one test to fail. A task can be saved without passing, but the list marks it "not tested", and opening a study with an untested task asks first.
   - **Preview:** the brief and the editor as a student sees them.
   - **Duplicate, archive and delete.** Only a task that no study or session has used can be deleted; any other task can only be archived.
   - **Versions:**
     - Saving a change to anything a student sees or is tested on creates a new version: a content hash as in Phase 1, plus a revision number (r1, r2, …) for people. Older versions stay, because sessions point to them.
     - The version list shows when each version was made, by whom, and which studies use it.
     - The reference solution is not part of the version, so changing only the solution creates no new version.
   - **YAML import and export**, one file per task (see §4).
2. **Task sets** (new page): ordered lists of tasks with a title. They can be created, edited and archived, and imported or exported as YAML with their tasks included.
3. **Study editor**, split into tabs: _Setup_ (the Phase 1 fields), _Conditions_, _Schedule_, _Questionnaires_, _Participants_, _Sessions_, _Data quality_ and _Activity_.
   - **Conditions:** add, rename and remove conditions.
     - Each condition has a support type, `none` or `scripted`, and the support rules of item 4. `llm` is shown as "Phase 4" and cannot be chosen.
     - After the study opens, conditions can be renamed but not added, removed or changed. Like the mode, this keeps the comparison between conditions clean.
   - **Assignment:** one of three methods.
     - `random`: simple randomisation.
     - `block`: permuted blocks. The block size is a multiple of the number of conditions, by default twice.
     - `manual`: the researcher picks the condition when generating participant codes.

     Test participants use their own blocks, so trial runs never take real allocation slots. Each participant records how and when they were assigned.

   - **Schedule:** sessions 1..N, each with a title, a task set and optional opening rules (question 2). Every condition gets the same sessions and the same tasks in the same order. When the study opens, the exact task versions are fixed (question 3).
   - **Participants:**
     - A list with each participant's code, condition, sessions done (for example "2 of 3"), test flag, consent and withdrawal.
     - Personal codes can be generated in bulk (question 1), for test participants or for manual assignment. They come as a printable list and a CSV, and are shown only once.
     - A researcher can withdraw a participant on their behalf after typing the participant code to confirm.
   - **Retention:** the existing "days to keep data after the study closes" setting now takes effect (see "Data lifecycle" below).
4. **Support engine** (in the API, as the reuse plan §3.6 decided):
   - Each condition has rules over the session's recent events:
     - `failed_runs`: N failed runs within S seconds;
     - `idle_after_error`: no editing for S seconds after a failed run;
     - `checkin_answer`: a check-in answered with one of the chosen items, such as frustrated or confused.
   - **Limits:** a cooldown between hints (default 3 min), no hint in the first S seconds of a task, and at most N hints per task.
   - **Every trigger is logged** as a `support.trigger` event, in every condition, with its outcome:
     - `delivered`;
     - `logged_only` (in `none` conditions);
     - `cooldown`, `too_early` or `task_limit` (a limit stopped it);
     - `no_hint_left`.

     The limits apply the same way in `none` conditions, so trigger counts can be compared across conditions.

   - **`scripted`:** the task's hints in order (the first trigger gives hint 1, the next hint 2, and so on), then the condition's general hint texts if the researcher wrote any. Hints stay on the server until they are delivered, so students cannot read them ahead.
   - **Non-biometric:** rules use task-level events only: runs, errors, test results, coarse pauses and check-ins. They never use typing rhythm, so they are allowed in course mode. This rule goes into `docs/ethics/biometrics.md` (BUILD_SPEC §1), marked "to be confirmed with the university's data protection officer".
5. **Questionnaires** (per study):
   - **Item builder:**
     - Likert items with a range, a step and end labels, so both a 1–7 scale and NASA-TLX's 0–100 in steps of 5 fit;
     - single or multiple choice;
     - free text.

     Items can be required. Likert items can belong to a subscale and be reverse-scored.

   - **When:** before a session, after it, or at the end of the study, for all sessions or chosen ones.
   - **Templates:**
     - NASA-TLX (raw), with the six official dimensions;
     - a technology-acceptance section (usefulness, ease of use, intention to use). Its item text is a marked placeholder that researchers replace with the exact items of their instrument.
   - After the study opens, a saved change creates a new version, as the consent text does.
6. **Data quality**, per study and on each session's page. For each session it shows:
   - events received, and the share of expected events (question 4);
   - events rejected;
   - the longest silence while the page was visible and online;
   - time hidden and time offline, and page reloads;
   - the clock offset and its spread;
   - the upload delay (how long events waited in the queue);
   - check-ins answered out of those shown;
   - consent status.

   Sessions outside set thresholds are flagged.

7. **Activity (audit log):**
   - It records who viewed a session, exported data, generated codes, withdrew a participant, or changed a study, condition, questionnaire, task or task set, and when.
   - Data deleted by the system is logged with the actor `system`.
   - Researchers see a study's activity; admins see the whole log.
   - Audit entries are never deleted.
8. **Timeline:** a support lane (triggers, hints and ratings) and markers for questionnaires.

### Student side

1. **Coming back for later sessions** (question 1):
   - At first join, the participant gets a personal code (for example `K7MP-4QXT`) to keep, with copy and download buttons. Next time they enter it on the join page and continue as the same participant.
   - The browser forgets the participant once a session is finished, so on a shared lab computer the next student does not continue as the previous one.
   - With manual assignment the study code does not work; participants join with the personal code the researcher handed out.
2. **Progress page:** "Session 2 of 3", with the next session's opening time if it is not open yet.
3. **Session flow:**
   1. the pre-session questionnaire, if any;
   2. the tasks;
   3. Finish, which ends the session as in Phase 1;
   4. the post-session questionnaire;
   5. after the last session, the end-of-study questionnaire;
   6. a thank-you page with the personal code and when the next session opens.
4. **Hints** (in `scripted` conditions):
   - A card in the task brief shows the hint and a "Why am I seeing this?" line with the trigger's reason, such as "3 failed runs in the last 2 minutes".
   - The student can mark it "Helpful" or "Not helpful", or dismiss it. The card stays until it is dismissed or the student changes task.
   - The browser asks for hints the same way in every condition, so the network traffic does not reveal the condition.
5. **Withdraw:**
   - "Withdraw from the study" is in the participant menu, on the progress page and in "What's being recorded".
   - A dialog explains that the data will be deleted and asks for confirmation.
   - Afterwards the token is refused with 410, so events still in the queue cannot bring data back.

### Data lifecycle

- **Withdrawal:**
  - The participant and their consent record are marked withdrawn.
  - Their events, sessions and questionnaire answers are left out of exports at once, and the next sweep deletes them (every 10 minutes; question 5).
  - The participant row (code, condition, withdrawal time, deletion time) and the consent record stay as a tombstone, so the study keeps a correct count of who joined and who withdrew.
- **Retention:**
  - Closing a study records `closedAt`. When `closedAt` plus `retentionDays` has passed, the sweep deletes all participant data of the study and keeps its settings and the audit log.
  - The study page warns from 14 days before the deletion, and reopening the study cancels it.
  - A study whose data was deleted cannot be reopened.

### Export additions

- `session_summary.csv`: one row per session, the table for comparing conditions. Columns:
  - participant and test flag, condition, session number and attempt;
  - duration and tasks solved;
  - runs and failed runs;
  - check-ins shown and answered;
  - triggers, hints shown and hints rated helpful.
- `task_versions.csv` replaces `tasks.csv` and adds the revision and the number of hints.
- `tasks/<id>@<version>.yaml`: the exact content of every task version a session used, without the reference solution.
- `schedule.csv`: each scheduled session with its task set and fixed task versions.
- Questionnaire tables:
  - `questionnaire_items.csv`: the codebook, every item of every version;
  - `questionnaire_answers.csv`: long format, one row per answer;
  - `questionnaire_scores.csv`: subscale means per response, with reverse-scored items applied.
- One CSV file per new event type. `participants.csv` gains the assignment method and the time the data was deleted.
- Every new table has a Zod schema, so the data dictionary documents it and CI checks it.
- Withdrawn participants' data is never exported.

### Seed

The demo study becomes a 2-condition, 3-session study:

- conditions: no support, and scripted hints;
- block randomisation;
- sessions of 3, 2 and 2 tasks;
- NASA-TLX after each session and the acceptance template at the end of the study.

16 synthetic participants are spread over sessions 1–3. Some drop out and one withdraws. Their triggers and hints come from the real rules module. The 7 bundled tasks get 2–3 scripted hints each.

## 2. Data model changes (need approval)

| Collection | Change |
| --- | --- |
| `tasks` **new** | `_id` = task id, `latestVersion`, `revision`, `status` (`active \| archived`), `solution` (never sent to students), `source` (`bundled \| dashboard \| import`), `testedVersion` (the last version that passed "Test this task"), `createdBy`, timestamps |
| `taskVersions` **new** | `_id` = `<taskId>@<version>`, `taskId`, `version` (12-hex content hash, as in Phase 1), `revision`, the content (title, language, difficulty, tags, prompt, starter code, tests, example tests, hints), `createdBy`, `createdAt`. Never changed after it is inserted. |
| `taskSets` **new** | `title`, `description`, `taskIds[]`, `createdBy`, timestamps, `archivedAt` |
| `questionnaires` **new** | `studyId`, `title`, `when` (`pre \| post \| end`), `sessions` (`all` or a list of numbers), `order`, `versions[]` (version, instructions, items, `publishedAt`) |
| `allocations` **new** | One document per study, block, and real or test participants: the permuted list of conditions and the next position, taken with an atomic update |
| `audit` **new** | `at`, `actor` (researcher id or `system`), `action`, `studyId?`, `target` (`kind`, `id`), `details?` |
| `migrations` **new** | Ids of the data migrations already applied (§6, step 2) |
| `studies` | `taskIds[]` is replaced by `schedule[]`: `title`, `taskSetId`, opening rules, and `tasks[]` of `{ id, version }` fixed when the study opens. Added: `assignment` (`method`, `blockSize?`), `closedAt`, `dataDeletedAt`. |
| `conditions` | `support` grows from `{ type }` to `{ type, rules[], cooldownSec, graceSec, maxPerTask, templates[] }`. |
| `participants` | `tokenHash` becomes `tokenHashes[]` (one per device). Added: `personalCodeHash` (unique), `assignment` (`method`, `block?`, `at`), `joinedAt`, `dataDeletedAt`. A participant can exist before joining (codes made in advance): `joinedAt` is then empty, and so is `conditionId` until assignment. Test participants get codes `T001`, `T002`, …, so the code pattern widens from `P\d{3,}` to `[PT]\d{3,}`. |
| `sessions` | `index` now means the scheduled session (1..N). Added: `attempt` (2 if, for example, session 2 timed out and the participant started it again) and `rejectedEvents`. `endReason` adds `withdrawn`. |
| `events` | The envelope adds `pageLoadId` and `seq` (question 4). Stored events add `source` (`client \| server`): `support.trigger` is made by the server and carries the session time of the moment it fired. |

### Event schema 1.1.0 (a minor bump: new types and optional fields)

| Type | Made by | Payload |
| --- | --- | --- |
| `support.trigger` | server | `triggerId`, `rule`, `reason` (plain language), `taskId`, `outcome`, `hintId?` |
| `hint.shown` | browser | `hintId`, `triggerId`, `taskId`, `source` (`task \| template`), `hintIndex`, `text`, `why` |
| `hint.rated` | browser | `hintId`, `rating` (`helpful \| not_helpful`) |
| `hint.closed` | browser | `hintId`, `reason` (`dismissed \| task_changed \| session_end`) |
| `questionnaire.response` | browser | `questionnaireId`, `version`, `when`, `answers[]` (`itemId`, `value`), `durationMs` |

Phase 1 events stay valid: they carry version 1.0.0 and no `seq`.

## 3. API (all under `/api`, validated with Zod, errors in the `ApiError` shape)

| Who | New or changed endpoints |
| --- | --- |
| Student | `POST /participants/login` (personal code → token; rate-limited), `GET /participants/me` (progress through the schedule), `POST /participants/me/withdraw`, `POST /sessions/:id/support` (every 5 s while the task view is visible: sends the session time, returns new hints and lets time-based rules fire). `POST /participants` also returns the personal code. `POST /sessions` starts the next scheduled session and returns its questionnaires. |
| Researcher, tasks | `GET/POST /tasks`, `GET/PUT/DELETE /tasks/:id`, `POST /tasks/:id/archive`, `GET /tasks/:id/versions/:version`, `GET /tasks/:id/yaml`, `POST /tasks/import` |
| Researcher, task sets | `GET/POST /task-sets`, `GET/PUT /task-sets/:id`, `POST /task-sets/:id/archive`, `GET /task-sets/:id/yaml`, `POST /task-sets/import` |
| Researcher, per study | `GET/POST /studies/:id/conditions`, `PATCH/DELETE /conditions/:id`, `GET/POST /studies/:id/questionnaires`, `PUT/DELETE /questionnaires/:id`, `GET /questionnaire-templates`, `GET/POST /studies/:id/participants` (POST generates codes), `POST /participants/:id/withdraw`, `GET /studies/:id/quality`, `POST /studies/:id/task-versions` (switch to newer task versions; only if question 3 is answered that way), `GET /audit?studyId=` |

Roles stay as in Phase 1: viewers read, researchers also edit, generate codes, withdraw and export, and admins also see the whole audit log.

## 4. Files (main additions)

```
packages/shared/src/      tasks.ts (versions, YAML format), task-sets.ts, conditions.ts (support rules),
                          questionnaires/ (items, templates, scoring), schedule.ts, quality.ts, audit.ts,
                          events/ (support.ts, hint.ts, questionnaire.ts)
packages/tasks/           tasks/<id>.task.yaml (the 7 tasks, one file each, with hints), src/yaml.ts
apps/api/src/             routes/ (tasks, task-sets, conditions, questionnaires, study-participants,
                          support, quality, audit),
                          services/ (tasks, assignment, schedule, support/{rules,engine},
                          questionnaires/scoring, withdrawal, retention, quality, audit),
                          db/migrations.ts
apps/web/src/app/         researcher/tasks/, researcher/task-sets/, the study tabs, join/return,
                          study/[studyId]/progress
apps/web/src/components/  task-editor/, questionnaire/ (builder and form), support/hint-card,
                          researcher/{conditions,schedule,participants,quality,activity}
docs/                     ethics/biometrics.md; ADR 0008 (returning participants),
                          ADR 0009 (support engine and hint delivery), ADR 0010 (tasks in the database)
```

**Task file format:** one YAML file per task, `<id>.task.yaml`, with the fields above as keys and code as block text. The editor imports and exports the same format, and the bundled tasks move to it, as BUILD_SPEC §6.6 asks ("files and the editor use the same format"). The CI check still runs every solution and starter code under Pyodide.

**Dependencies:** no new packages. The API starts using `yaml`, which `packages/tasks` already uses; Monaco and `react-markdown` are already in the web app.

## 5. Tests

- **Unit:**
  - block randomisation: every block is balanced, and test participants are kept apart;
  - support rules: each rule, the cooldown, the start-of-task grace period, the per-task limit, hint order, and `none` and `scripted` logging the same triggers;
  - task versions: the hash, revisions, archive and delete rules, and a YAML round trip;
  - questionnaire schemas and scoring (reverse-scored items, the NASA-TLX mean);
  - the schedule: the next session, the opening rules, test participants skipping dates, and a timeout leading to attempt 2;
  - data-quality metrics;
  - the migration of Phase 1 documents.
- **API integration (real MongoDB):**
  - concurrent joins never break a block;
  - withdrawal: 410 afterwards, deletion by the sweep, the tombstone, and exports without the data;
  - deletion when retention ends;
  - an audit entry for each audited action;
  - personal-code login and its rate limit;
  - the support poll.
- **End-to-end (the "done when"):**
  1. A researcher creates a task in the editor with tests, a scripted hint and a reference solution, and "Test this task" passes.
  2. The researcher puts the task in a task set and creates a study with the conditions "No support" and "Hints", 3 sessions using that set, and a post-session questionnaire.
  3. The researcher generates one test code per condition (manual assignment) and opens the study.
  4. Each test participant does all 3 sessions. In "Hints", 3 failed runs bring the hint with its "why" line, and the participant rates it helpful. In "No support", no hint appears.
  5. The export's `session_summary.csv` has 6 sessions, 3 per participant, linked by participant id. Every session lists the same task version. Both conditions have `support.trigger` rows: `logged_only` in one, `delivered` in the other. Every CSV header matches the data dictionary.
- **A second end-to-end test:** a participant withdraws, and their data disappears from the export.
- The Phase 1 end-to-end tests are updated for the new demo study.

## 6. Order of work (each step one or more small commits, on branch `phase-2`)

1. Shared schemas: tasks and versions, task sets, conditions and rules, the schedule, questionnaires, the new events (1.1.0) and the audit log. Regenerate the dictionary.
2. Data migration on API start, idempotent and recorded in `migrations`:
   - the bundled tasks go into `tasks` and `taskVersions`;
   - each Phase 1 study gets a task set made from its `taskIds` and a one-session schedule;
   - participants get `tokenHashes`;
   - conditions get default rules.
3. Tasks in the database: the task and task-set API, and YAML import and export. The bundled tasks move to single YAML files with hints.
4. The task library and editor in the dashboard, with "Test this task" and preview.
5. Conditions, assignment and the schedule (API and study editor tabs); personal codes, returning participants and the progress page.
6. The support engine, hint delivery, the hint card and the timeline's support lane.
7. Questionnaires: the builder, the templates, the student form and scoring.
8. Withdrawal, retention and the sweep; the audit log and activity views.
9. `pageLoadId` and `seq` in the logger; data-quality metrics and views.
10. Export additions, the seed update, the end-to-end tests, `docs/ethics/biometrics.md`, the ADRs, README, PROGRESS and the data dictionary. Then stop for your review.

## 7. Risks

1. **Size.** Phase 2 is the largest phase. The study editor is already about 750 lines, so it is split into tabs before anything is added. If you want an earlier look, the end of step 4 (the task editor) is a natural point to review.
2. **Lost personal codes break the link between sessions.**
   - The code is shown with copy and download buttons and repeated on every thank-you page.
   - Researchers who hand out printed codes can keep their own list outside Tunnelma.
   - A participant who loses the code can only start again as a new participant.
3. **Changing Phase 1 data.** Dev databases and the demo hold Phase 1 documents. The migration is tested on seeded Phase 1 data, and `pnpm seed --reset` rebuilds the demo.
4. **Deletion cannot be undone.** Withdrawal and retention deletion ask for confirmation (typing the participant code or the study title), leave audit entries, have integration tests, and retention gives a warning period first.
5. **Poll load.** 100 students asking every 5 s make 20 small requests per second, which is fine for now. Phase 3 brings a WebSocket that can carry hints instead.
6. **Instrument wording.** NASA-TLX is public domain and ships with its official wording. TAM and UTAUT item wording is copyrighted, so that template has placeholders that researchers replace.
7. **Hidden tests still reach the browser** (a Phase 1 known issue). Hints, reference solutions and other conditions' settings do not.

## 8. Open questions (my recommendation in brackets)

1. **How do participants come back for sessions 2 and 3?** BUILD_SPEC asks for persistent pseudonymous ids, but not how a student proves who they are on another day or another computer. [A personal code made at first join and shown once, with copy and download, that the student types next time. Only its hash is stored. Researchers can also generate codes in advance, which manual assignment and test participants need. The browser forgets the participant after Finish, for shared lab computers.]
2. **When does a later session open?** [After the participant's previous session has ended. Each session can also have two optional rules: an opening date, and a minimum gap after the previous session (for example 6 days). Test participants ignore both.]
3. **Task versions in an open study.** Editing a task creates a new version. Should studies that are already running pick it up? [No. Opening a study fixes its task versions, and the study page offers "use the newer version" as an explicit, audited action. Both conditions always get the same version.]
4. **"% of expected events received".** This needs a way to notice missing events. [Add `pageLoadId` (one per page load) and `seq` (1, 2, 3, … within it) to the envelope; a gap in `seq` is a lost event. The alternative is an estimate from the once-a-minute `clock.sync` events, which misses short losses.]
5. **When is a withdrawn participant's data deleted?** [It is left out of exports at once and deleted by the next sweep, within 10 minutes. A tombstone row and the consent record stay. The alternative is a grace period, for example 7 days, in which a researcher can undo a mistaken withdrawal.]
6. **Live monitor.** BUILD_SPEC §6.2 lists one, but no phase includes it. [Add a small "active now" panel to the data-quality tab: active sessions, last seen and events per minute. It uses the same numbers. The alternative is to leave it for Phase 5.]

**Not in this phase:**

- `llm` support (Phase 4);
- groups and collaboration scripts (Phase 3);
- counterbalanced task orders, until a study needs them;
- the Finnish UI (Phase 5);
- keeping a withdrawn participant's earlier data. Some ethics boards allow it; it would be a study setting.
