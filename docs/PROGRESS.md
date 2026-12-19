# Progress

## Phase 5: Real-world readiness

Status: built on branch `phase-5` from 2026-12-18 to 2026-12-20, awaiting review. Plan approved on 2026-12-18 ([plans/phase-5.md](plans/phase-5.md)). Steps 1–5 of the plan's order of work are merged into `main` (PR #10); steps 6–11 are on the branch. Version 1.0.0 is tagged after your approval (decision 13). Decisions in [ADR 0018](adr/0018-deployment.md) (deployment), [ADR 0019](adr/0019-security-baseline.md) (the security baseline), [ADR 0020](adr/0020-accounts.md) (accounts), [ADR 0021](adr/0021-participant-language.md) (the language participants see) and [ADR 0022](adr/0022-embedding.md) (participant pages in a course platform's frame), and in the [threat model](security/threat-model.md).

### Done

- **Production stack** (`deploy/`): Caddy with HTTPS (automatic certificates, the university's own, or an internal CA for testing) and HSTS; the web app, the API, the ML service and MongoDB on internal networks, with only ports 80 and 443 published. `setup.sh` writes `deploy/.env` and the secrets once; MongoDB has an admin user and an app user limited to the Tunnelma database.
- **Secrets from files:** `MONGODB_URI_FILE`, `GEMINI_API_KEY_FILE` and `OPENAI_COMPAT_API_KEY_FILE`, mounted as Docker secrets, so they do not show in `docker inspect`.
- **Logs:** on servers the API writes one JSON line per request and per error, with no tokens, cookies, bodies, codes, participant ids or addresses. Caddy logs errors only.
- **Backups:** a nightly `mongodump`, compressed and encrypted with an age public key, kept 14 days. `setup.sh` can make the key pair and shows the private key once. `deploy/restore.sh` decrypts the whole file before it touches the database, then applies again the withdrawals and audit entries that came after the backup, and restarts the app even when the restore fails.
- **CI deploy job:** builds the production stack, runs a study end to end against it (`pnpm --filter @tunnelma/web test:deploy`), backs it up, wipes it, restores it and checks the data is back.
- **Headers on every page:** a Content Security Policy with `frame-ancestors 'none'` (participant pages: the platforms in `EMBED_ORIGINS`, see below), `Permissions-Policy`, `Referrer-Policy: no-referrer` and `nosniff`; API responses are `no-store`.
- **Rate limits** with `Retry-After`, listed in `apps/api/src/limits.ts`: uploads, the support poll, live messages and chat per participant; exports and hint tries per researcher; joins and logins count failures per address, so a class of 100 behind one address still gets in.
- **Route list:** `apps/api/src/route-list.ts` names every API route with who may call it and its limit. A test fails when the served routes differ, and checks each route's access. `pnpm routes` writes the list into the threat model, and a test checks it is current.
- **Dependency scans:** `pnpm audit --prod`, `pip-audit` for the ML service (`pnpm ml:audit`) and a licence check (`pnpm licenses:check`: permissive licences in shipped code, no GPL or AGPL anywhere), in CI on every push and weekly. Monaco's DOMPurify is overridden to 3.5.1 past two advisories.
- **Accounts:** researchers change their own password, which ends their other logins. Admins have an Accounts page: make an account with a one-time password, change a role, reset a password, deactivate and reactivate. Someone with a one-time password must choose their own before anything else opens, and `create-researcher`'s random password works the same way. Every change is in the activity log. Migration `2026-12-006-accounts`.
- **Threat model** ([security/threat-model.md](security/threat-model.md)) and [SECURITY.md](../SECURITY.md), which asks for reports through GitHub's private vulnerability reporting.
- **Finnish for participants** ([ADR 0021](adr/0021-participant-language.md)):
  - A study chooses the language its participants see, English or Finnish, when it is made; it can change until the study first opens. Migration `2026-12-007-study-language` gives older studies English.
  - Everything participants see is in it, from the consent page to the thank-you page: the task view, check-ins, hints, collaboration prompts, chat, the camera check, questionnaires' built-in parts, withdrawal and error messages. The join page follows the browser's language until the study is known.
  - Typed dictionaries (`apps/web/src/i18n/en.ts` and `fi.ts`) with a `useT()` hook; a missing Finnish text fails the type-check. Dates and numbers through `Intl`; `<html lang>` and tab titles follow the language.
  - The texts the server writes for participants (why a hint, check-in or prompt appeared, and prompt texts) are worded in the study's language and logged as shown.
  - Researchers choose the language on the new-study page and the Setup tab. The template consent text and check-in wording, new session titles, generated hints and the consent paragraph for them follow it.
  - Tests: the dictionaries have the same keys and no empty texts; the study language in the API (default, locked once open, generated hints follow it); Finnish reasons and prompts in the support engine and live rooms; and end-to-end test `finnish.spec.ts`, a Finnish study from joining to finishing in a browser that asks for English.
- **Accessibility** ([docs/accessibility/](accessibility/README.md)):
  - axe (`@axe-core/playwright`) checks the WCAG 2.1 A and AA rules in end-to-end test `accessibility.spec.ts`: every page a participant goes through, with the check-in, hint and dialogs open, and the researcher's main pages. Serious and critical findings fail.
  - End-to-end test `keyboard.spec.ts`: a student from joining to finishing with the keyboard alone.
  - Fixes: text contrast in both themes (the subtle grey, the task view's dim grey and the editor's line numbers), scrolling panels (test results, terminal, event lists) as focusable regions, required questionnaire items named properly, and the editor's role description in the study's language.
  - A polite live region in the task view reads out run results, new hints with their text, collaboration prompts, check-ins and the Tab switch, in the study's language.
  - In the code editor, Ctrl+M (Ctrl+Shift+M on a Mac) switches Tab between indenting and moving the focus. The task view shows the keys, the editor's name says them and the status bar shows when Tab moves focus.
  - The participant pages' accessibility tree was read through; `docs/accessibility/README.md` records what is checked, what was fixed and the manual screen reader check still to do. `statement.md` and `statement.fi.md` are templates for the accessibility statement a Finnish university publishes.
- **Load test** (`pnpm load`, [scale-test.md](scale-test.md)): plays a class through the web server's `/api` and live connection, with the seed script's simulated students working alone and in pairs (every keystroke of a pair through the server), the support poll, check-ins, reloads, lost networks and closed tabs, and a researcher watching. It then exports both studies and checks that every accepted event is there exactly once and nothing else is. CI runs a 2-minute version with 10 students on every push.
  - 100 students for 30 minutes on a laptop running the production builds: no errors, nothing lost or stored twice, uploads answered in 13 ms at the median and 76 ms at the 95th percentile, and the API at 14 % of one core. 200 students for 10 minutes: the same, with the API at 21 %.
  - Found and fixed: lookups by token, personal code and slug did not use their partial indexes (`stringValue`), and the web server's forwarding could lose a request on a connection the API was closing (`ECONNRESET`, a 500); the API now keeps idle connections for 65 s, so the web server always closes them first.
- **Researcher guide** ([docs/guide/](guide/README.md)): start here, deploying on a server (a university server, cPouta or ePouta), setting up a study, running a session in class (a checklist, what students see, what to do when something goes wrong), the export and its files, analysis, ethics, backups and upgrades, and troubleshooting. Sizes and network use come from the load test.
  - Screenshots from the seeded demo, taken by `pnpm --filter @tunnelma/web guide:screenshots` against a running Tunnelma, so they can be taken again when the pages change.
- **Sample notebook** ([guide/notebook/analysis.ipynb](guide/notebook/analysis.ipynb)): leaves out test participants, draws one session's timeline, shows the check-in answers per condition, joins the questionnaire scores and compares each condition with the first per participant (Mann–Whitney U and Hedges' g with its 95 % interval, no p-value below 5 participants per group, after the tutor's `ab_report.py`). Its packages are in a uv project with a lock file next to it; `demo-export.sh` downloads the demo study's export to try it on. A CI job runs it on the demo export on every push.
- **Restore waits for the app:** `restore.sh` returns once the API and the web app pass their health checks. On GitHub, one run of the deploy job failed its check after the restore because the check began while the web app was still starting.
- **Integrations** ([integrations.md](integrations.md)): links and embedding from TIM or Moodle are built; an LTI 1.3 launch from Moodle, a Lab Streaming Layer bridge and a runner for other languages such as C# are explored (what each would take, what it changes for pseudonymity, how to test it).
  - `EMBED_ORIGINS` names the course platforms that may show the join and study pages in a frame; every other page, and every page when it is empty (the default), still refuses all frames. Entries must be https origins without a path or wildcard, or the build stops. Fixed when the web app is built, so Docker passes it as a build argument.
  - A framed lab study with webcam or mouse features shows a link to open it in its own tab, on the consent page and when a returning participant starts a session; the frame then records nothing more, so only the new tab writes to the session.
  - Tests: unit tests of the setting; end-to-end test `embed.spec.ts` with a stand-in course page served from an allowed origin (a course study joined in the frame, the headers per page, a lab study's consent and a returning lab participant's session).
- **Open-source files:** [CONTRIBUTING.md](../CONTRIBUTING.md) (setting up, what the project will not give up, changing events and stored data, and versions), [CITATION.cff](../CITATION.cff) with Talha Bin Nayyar as the only author, [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) (Contributor Covenant 2.1), and issue templates for bugs and ideas that send security problems to private reporting.
- **Changelog** ([CHANGELOG.md](../CHANGELOG.md)) in the Keep a Changelog format: 0.1.0–0.4.0 for Phases 1–4 from these notes, and 1.0.0 for this phase, dated when it is tagged.
- **Versions:** Tunnelma follows semantic versioning from 1.0.0. The event schema keeps its own version: minor for new event types and optional fields, major for removing, renaming or changing them. CONTRIBUTING.md and the data dictionary say so; the schema stays 1.3.0 in this phase.
- **README:** "Getting started" points to the guide and shows how to try Tunnelma locally; Phases 1–4 are ticked on the roadmap (decision 12).
- **Tests:** 850 unit and integration tests (shared 226, tasks 29, web 232, API 363), 101 pytest tests for the ML service and 20 Playwright tests, all passing. New in this phase's later steps: the API's keep-alive limits, the embed setting, and end-to-end test `embed.spec.ts`. CI jobs: checks and end-to-end tests, the ML service, the notebook, the Docker stack with a short load test, the production stack with backup and restore, and the weekly dependency scans.
- **Privacy and ethics pack** ([docs/ethics/](ethics/README.md)): a privacy notice template and consent text templates for course and lab studies, in English and Finnish; course and lab mode explained for ethics boards (`modes.md`); inputs for a data management plan (`data-management.md`); and material for a DPIA (`dpia-summary.md`). Each says that it helps with ethics review and does not replace it or legal advice.

### Changes from the plan

- Deactivation uses the existing `disabledAt` instead of a new `active` field, so accounts gain only `mustChangePassword`. Its migration is `2026-12-006-accounts`, so the study language's is `2026-12-007-study-language`.
- `Permissions-Policy` allows the camera on every page of Tunnelma, not only study pages: a document keeps its first page's policy through in-app navigation, so a student who joined on `/join` could not turn on the camera on the study page. Other origins never get it, and the camera is still asked for only in lab studies with consent.
- All API responses are `no-store`, not only research data and exports.
- The plan did not say which language pages use before a study is known: the browser's preferred language decides, Finnish if it comes first, else English.
- Reasons the server and the browser write for participants (hints, check-ins, prompts) are logged in the study's language, as shown, rather than in English, so the data says what the participant read.
- The licence check allows two exceptions in shipped code, both used unmodified: Pyodide (MPL-2.0) and the image library `sharp`'s libvips (LGPL-3.0), which Next.js uses on the server.
- Tab leaves the editor through Monaco's `tabFocusMode` option and our own Ctrl+M binding, not Monaco's command, which was not loaded and announces only in English.
- In the ethics pack, the participant-facing templates (privacy notice, consent texts) are in English and Finnish; `modes.md`, `data-management.md` and `dpia-summary.md` are for the research team and reviewers, and are in English.
- Monaco's find box, command palette and context menu are not loaded at all, so they are not an English part of Finnish studies (step 5 noted them as one).
- The load test ran on a laptop with the production builds outside Docker and MongoDB in Docker: the full Docker stack starved the laptop's Docker machine of memory (scale-test.md says why). No virtual machine like the planned server was available (decision 11).
- The browser sends event batches every 2 s, not 5 s as the plan said; the load test does the same.
- A 200-student class was also played, for 10 minutes, to see how the load grows.
- The notebook is `docs/guide/notebook/analysis.ipynb`, in a folder with its uv project, not `docs/guide/analysis.ipynb`. It is saved with its results on the demo export, so it can be read before it is run.
- The screenshots are taken against a running Tunnelma, not in CI: the pictures are checked by eye before they are committed.
- The join link is the existing `/join/<code>`, not a new `/join?code=…`.
- Only lab studies with webcam or mouse features open in their own tab; a lab study without them can run in a frame like a course study.

### Not done

- The load test on a virtual machine like the planned server.
- The manual check of the participant pages with a screen reader (VoiceOver or NVDA). Its checklist is in [accessibility/README.md](accessibility/README.md#manual-check-with-a-screen-reader).
- Finnish versions of the questionnaire templates (NASA-TLX, technology acceptance): they stay English until validated translations are supplied (decision 9).

### Known issues

- The guide's notes for cPouta and ePouta have not been tried there (plan risk 2).
- The CI notebook job has run only locally so far; its first run on GitHub comes with the next push.
- Embedding is tested with a stand-in course page; a real check in TIM and Moodle needs someone with access to them (plan risk 7).
- Rate limits and failed-login counts are kept in memory, so they start again when the API restarts (one API process, ADR 0013).
- The landing page is English in Finnish studies.
- The Finnish texts, including the Finnish templates in the ethics pack and the accessibility statement, have not yet been read by a native speaker.
- The axe checks do not go through the group waiting room and chat or the lab camera check.
- The load test's numbers come from a laptop, not a server; the CPU figures are reliable, the memory figures of the processes outside Docker are lower bounds.
- The ethics pack's legal references (GDPR articles, the Data Protection Act's sections 4 and 31, the Act on the Provision of Digital Services) need the data protection officer's check before use.

## Phase 4: Adaptive support and optional ML

Status: built on branch `phase-4` on 2026-12-18, awaiting review. Plan approved on 2026-12-18 ([plans/phase-4.md](plans/phase-4.md)). Steps 1–3 of the plan's order of work, review point A (generated hints end to end), are merged into `main` (PR #8); steps 4–7 are on the branch. Decisions in [ADR 0015](adr/0015-generated-hints.md) (generated hints), [ADR 0016](adr/0016-state-estimation.md) (state estimation and the ML service) and [ADR 0017](adr/0017-webcam-and-mouse-features.md) (webcam and mouse features), and in the ethics notes: [biometrics.md](ethics/biometrics.md), with two new questions for the data protection officer, and the new [generated-hints.md](ethics/generated-hints.md).

### Done

- **Shared schemas:** event schema 1.3.0 with `llm.call`, `state.estimate`, `signal.face` and `signal.mouse`; the study's generated-hint, estimation and signal settings; the `estimated_state` rule; and `hints.csv`. Migration `2026-12-005-llm-and-estimation`.
- **Providers:** Gemini, any OpenAI-compatible server, and a fake model for tests (`LLM_FAKE=true`), set up from the API's environment only (`.env.example`). Docker compose passes the keys through when they are set.
- **Prompt `hint-v1`:** a solo and a group system prompt, pinned by SHA-256 in a test. The request holds only the task, the code, the latest error or failed tests, a neutral reason and the earlier hints on the task. A test checks that ids, check-in answers and the reference solution never reach it.
- **Output check:** rejects empty or long replies, more than three sentences, code blocks, long inline code, Python-looking lines and lines or 6-token runs of the reference solution that the student's code does not already have. A corpus over every bundled task tests it.
- **Generation:** one hint per trigger, written in the background and given through the support poll. One retry within the study's time limit, after a quick transient failure or a reply that failed the check. Each request is an `llm.call` event in every member's session.
- **Fallback:** the task's next scripted hint, then the condition's general hints, then the prompt version's fixed neutral hint. `hint.shown.fallback` records why: `timeout`, `rejected`, `error`, `budget`, `paused`, `not_configured` or `interrupted`.
- **Student side:** generated hints say "Written by AI". The consent screen and "What's being recorded" say that the task, the code and the last error go to the provider and that nothing identifying is sent.
- **Researcher side:**
  - "Generated hints" is a support type in the Conditions tab.
  - The Setup tab has the model's settings (fixed once the study opens, except for the pause) and the prompt text, plus a paragraph to copy into the consent text.
  - "Try a hint" shows the request as sent, the replies, the check and the hint. Trials are audited and counted, but are not participant data.
  - A usage card shows requests, fallbacks and tokens per day against the budget.
  - In a session's events, each model request opens to show the request and reply.
- **Export:** `hints.csv` has one row per hint given, with the last request, the reply, the model and the prompt version; `prompts/<version>.md` has the prompt texts.
- **Tests:** unit and API tests for all of the above; end-to-end test 1 (`llm-hints.spec.ts`).
- **ML service** (`services/ml`, [its README](../services/ml/README.md)):
  - A uv project (Python 3.13, FastAPI, numpy) with `GET /health`, `GET /v1/models` and `POST /v1/estimate`, errors in the API's shape. It keeps no state and reads no database.
  - Models are one JSON file each (weights, scaler, feature names, labels) with a required model card; the version is the file's SHA-256. Any broken model stops the service at startup.
  - The guard: `app/features.json` is generated from the allowlist in `packages/shared` (`pnpm ml:features`, checked by `pnpm check` and CI). A course model with a feature outside it stops the service, and a request that sends a course model a keystroke, mouse or face feature is refused. A Vitest test checks that no course feature name suggests those signals.
  - `pnpm ml:dev` (127.0.0.1:4100) and `pnpm ml:check` (ruff and pytest). 79 pytest tests.
  - Docker: an `ml` service with no published port, on an internal network shared only with the API. CI runs ruff and pytest in a new job, and the Docker job checks that the API reaches the service and the web app does not.
- **Course features** (`apps/api/src/services/ml/features.ts`): the 18 features of the plan's table, counted on a grid of whole session minutes from events before the moment estimated. Edits count only as minutes with an edit. A test checks that adding signal events, or moving edits within their minute, changes nothing (guard 3). In a group, the work (task changes, edits, runs) is the group's and the rest (check-ins, visibility, hints) the member's own.
- **Training data:** `pnpm ml:dataset export.zip` turns a study export into one row per answered check-in, with the features of the moment it appeared and the answer as the label. `pnpm seed --training-data` adds a closed synthetic study of 96 participants to train on; the demo study is unchanged.
- **Training** (`pnpm ml:train`): checks the table (a course model gets no keystroke, mouse or face column, guard 2), cross-validates logistic regression in five folds split by participant against two baselines, fits on every row and writes `model.json`, an HTML report and a first model card. The same table and seed give the same model, and the service's probabilities match training's.
- **`course-v1`:** trained on the synthetic study (590 rows from 94 participants). On participants it has not seen: macro-F1 0.66 and ROC AUC 0.72, against 0.56 for repeating the last check-in answer. Its card says what that does and does not show. The training table ships with it, and a test rebuilds the model from it.
- **Estimates:** in studies that choose a model, the support poll asks it once per whole session minute (from the second minute) about the task on screen and stores a `state.estimate` event with the features sent. The client waits 2 s at most; when the service is down the estimate is `unknown` with the error. The client refuses to ask a lab model for a course study (guard 5). `ML_URL` sets the address (Compose: `http://ml:4100`); the API says at startup whether the service answers.
- **The `estimated_state` rule** reads those estimates in the same poll, with the same limits as the other rules; its default is 0.7, twice in a row. Group conditions cannot use it.
- **Researcher side:** "State estimation" on the Setup tab lists the service's models that suit the study's mode, marks synthetic ones and shows the model card (`GET /ml/models`); the choice is fixed once the study opens. The Conditions tab has the estimate rule. Session timelines have an Estimates lane.
- **Tests:** pytest tests for the service, training and the shipped models; API tests for the client, estimates (solo and group), the rule and the models route; end-to-end test 2 (`estimates.spec.ts`), for which Playwright and CI start the ML service.
- **Lab signals** ([ADR 0017](adr/0017-webcam-and-mouse-features.md)):
  - The session start tells the browser which signals the session records: the study's choice and the participant's consent, all off in course mode. Only then is the signal code loaded, by a dynamic import.
  - Webcam: the study kit's face engine (MediaPipe Face Landmarker, `@mediapipe/tasks-vision` 1.2.3) in a worker, behind the kit's egress guard. `apps/web/scripts/face-assets.mjs` bundles the worker, copies MediaPipe's wasm into `public/face/` and downloads the model at build time, checked by SHA-256. Frames go to the worker as ImageBitmaps and only numbers come back.
  - A camera check after consent shows a preview and whether a face is found; the participant can go on without the camera.
  - Mouse: pointer movement, clicks and idle time, with time over the task text, the editor and the output.
  - Both are summarised every 5 s into `signal.face` and `signal.mouse` events, plus a last window of at least 1 s.
  - A Content Security Policy on study pages and on `/face/`: requests only to Tunnelma's own origin.
  - The Setup tab of a lab study has "Lab signals": webcam features, facial-expression scores (off by default) and mouse features, fixed once the study opens.
- **Lab estimates:** a lab study with a lab model sends the course features plus nine features of the last minute of windows (face share, eye openness, blinks a minute, gaze spread, head movement, mouse travel, speed, clicks and idle share). Without both a webcam and a mouse window in that minute, the estimate is `unknown` with the error `no_signals`, and the service is not asked. The Setup tab warns when a lab model is chosen in a study that does not record both. `pnpm ml:dataset --lab` builds lab training tables.
- **`lab-v1`:** trained on a closed synthetic lab study (599 rows from 94 participants). On participants it has not seen: macro-F1 0.68 and ROC AUC 0.77, against 0.58 for repeating the last check-in answer. Runs carry most of its weight; its card says that the webcam and mouse relations are invented by the seed script and add little. Its table ships with it, and the test that rebuilds `course-v1` rebuilds it too.
- **Seed:** "Demo: lab session" (join code `CAMERA`), ten synthetic participants with webcam and mouse windows driven by the same strain as their runs and check-ins; three declined one signal. `pnpm seed --training-data` also adds the closed lab training study. Signals come from a separate random stream, so the other demos are unchanged.
- **Data quality:** for each signal a session records, the windows, the share of the task time they cover and, for the webcam, the share of frames with a face. An ended session whose recorded signal covers less than 90 % is flagged (`signals_missing`), for example when the camera never started. The quality tab and the session page show them.
- **Tests:** unit tests for the windows, the mouse recorder, the face extraction, which signals a session records, the lab features, the lab dataset, signal coverage and the lab demo; end-to-end test 3 (`lab-signals.spec.ts`) with Chromium's fake camera: windows arrive, `lab-v1` estimates appear on the session page and in the export, the privacy scan passes (every request to Tunnelma's own origin, no image data in any request body or in browser storage), and a participant who declines gets no camera check and no signal code.
- **Docs:** ADRs 0015–0017, the two ethics notes, the ML service's README and the data dictionary.

### Changes from the plan

- The providers call the HTTP APIs with `fetch` instead of `@google/genai`, so one stub server tests both and no SDK is added.
- Usage counts are kept per study and day in a new `llmUsage` collection. It holds counts only, so withdrawal leaves it alone.
- A hint asked for by a check-in or estimate trigger reads the code from the latest snapshot, which can be up to 30 s old.
- The feature allowlist is in `packages/shared/src/ml.ts`, not `ml/features.ts`.
- The ML service's tests use `httpx2` instead of `httpx`: Starlette's test client now warns that `httpx` is deprecated.
- uv skips releases from the last day (`exclude-newer`), as pnpm's release-age check does.
- An estimate describes the start of a session minute, from the events before it, and is made at the first poll in that minute. No estimate is stored for a minute in which the task on screen opened, rather than an `unknown` one. `unknown` means that the service did not answer or, for a lab model, that the minute before had no webcam or mouse window (`no_signals`).
- `state.estimate` may leave out the model's version and `synthetic` flag when the service did not answer, instead of guessing them.
- scikit-learn 1.10 takes `alpha` (1/C) for regularisation; the report and card say so.
- The model card is shown as plain text on the Setup tab, since the Markdown renderer has no tables.
- The Content Security Policy covers every study page, course studies included, not only lab ones, so the policy does not depend on the study.
- The session start response gains `signals`, so the browser knows what to load without reading the consent records itself.
- The face engine runs only in a worker; the kit's main-thread fallback was not ported. Browsers without Workers, OffscreenCanvas or WebGL go on without webcam features.
- MediaPipe stays at 1.2.3, the version the kit's network check passed.
- A lab model needs both signals in the last minute. The service refuses a request with a feature missing, and filling one in with zeros would describe a participant who sat still.
- `lab-v1` was trained on a separate closed study from `pnpm seed --training-data`, like `course-v1`, not on the lab demo, which stays small for trying the student side.
- Signal coverage is the share of the task time (from the first task opened to the last event) that windows cover, rather than windows received against those expected. On the session page, where the consent is not loaded, a signal counts as recorded if any of its windows arrived.
- `signal.face`'s `irisH` description now says which way it runs: from the subject's right (0) to their left (1).

### Not done

- Nothing planned for Phase 4 is left open. As the plan says, these are out of scope: Gemini through Vertex AI, costs in euros, the `estimated_state` rule in group conditions, showing estimates to students, typing timing, sequence models, models trained on real data and hints over the WebSocket.

### Known issues

- The shipped models learned the seed script's rules, not students; `lab-v1`'s webcam and mouse relations are invented. Both are labelled synthetic everywhere, and estimation is off by default.
- Chromium's fake camera shows no face, so end-to-end test 3 checks the pipeline, not the face features. The head-pose signs have not been checked against real faces (reuse plan risk 5).
- `pnpm build` and the Docker build download the face model once (about 3.7 MB, cached in `apps/web/.cache/`); `pnpm dev` only warns when it cannot.
- The output check cannot catch a solution described in words, and student code goes to the provider as written, names in comments included ([generated-hints.md](ethics/generated-hints.md)).
- The data protection officer has not yet answered the questions in the [biometrics note](ethics/biometrics.md), now eight.

## Phase 3: Collaboration

Status: built on branch `phase-3` on 2026-12-12 and 2026-12-13 and merged into `main` (PRs #6 and #7). Plan approved on 2026-12-12 ([plans/phase-3.md](plans/phase-3.md)). Decisions in [ADR 0013](adr/0013-live-connection.md) (live connection) and [ADR 0014](adr/0014-groups-and-attribution.md) (groups and attribution), and in the [biometrics note](ethics/biometrics.md), which has two new questions for the data protection officer.

### Done

- **Shared schemas:** groups, how groups form, collaboration settings per condition, live messages, the group export rows, and event schema 1.2.0 with `group.formed`, `group.presence`, `chat.message`, `script.trigger`, `script.shown`, `script.closed` and `task.open.by`. Migration `2026-12-004-groups` gives existing studies, conditions and participants the solo defaults.
- **Live connection** ([ADR 0013](adr/0013-live-connection.md)):
  - One WebSocket per browser in a group session, at `/api/live`, through the web server's rewrite like every other call. Forwarding was tested under `next dev` and with the standalone build, so no reverse proxy is needed.
  - Login with the first message, never in the URL.
  - Binary frames carry Yjs sync and cursors; text frames carry JSON messages checked with Zod.
  - A heartbeat, and reconnection with backoff.
  - One room per group in the API. Each group's document is saved to `groupDocs`, so a restart loses only the connections.
- **Groups** ([ADR 0014](adr/0014-groups-and-attribution.md)):
  - Every member keeps their own session, and the sessions share a `groupId`.
  - Groups form first come, first served from a waiting room per condition and scheduled session, or from teams of codes the researcher makes. After the wait limit (5 minutes by default) a student can start alone.
  - Members appear as Violet, Amber, Teal and Rose. A group ends when every member's session has ended.
- **Attribution:**
  - The server records `code.edit` from the shared document, one member and at most one second per event, with a `docVersion` per task. The events rebuild the shared code exactly, which a test with random concurrent edits checks.
  - Browsers in a group send no `code.edit`, and the API refuses it from them.
  - Runs, chat messages and check-ins belong to the member who made them; `task.open` names who moved the group.
  - Triggers about the whole group go into every working member's session under one `triggerId`.
- **Student side:**
  - **Waiting room:** how many members are there and how long the student has waited (by the server's clock), "Start on my own" after the wait limit, and "Keep waiting".
  - **Shared editor:** each member's cursor and selection in their colour, and undo of one's own typing only (a small Monaco binding with `Y.UndoManager`).
  - **Shared task and runs:** the task on screen is the group's, with a notice when a member moves it. Runs show for everyone as "Run by Amber", and a passing run solves the task for the whole group.
  - **Finishing:** each member finishes on their own, and the others are told.
  - **Chat** beside the task brief: up to 500 characters, by colour name, with a line where the group changed task. A message shows as sending until the server confirms it and can be sent again after 10 s. A reload shows the history.
  - **Collaboration prompts** in the hint card's style, with "Why am I seeing this?". They are logged as `script.shown` and `script.closed`, and survive a reload. While a run waits for explain-before-run, the Run button reads "Run now".
  - **"What's being recorded"** lists what group work adds.
  - **Withdrawal:** in studies with group conditions, the consent screen says what withdrawing leaves of the group's work (plan decision 4), as do "What's being recorded" and the withdraw dialog during group work.
- **Collaboration scripts**, run by the server in each group's room:
  - **`role_swap`:** roles are given when the group forms, rotate in joining order after the condition's minutes with someone connected, and pass on when the driver finishes.
  - **`explain_before_run`:** shown, the run waits for "Run now", and the wait is logged. It has a cooldown.
  - **`turn_taking`:** fires when one member typed more than a set share of the group's characters in the window. It reads amounts only.
  - Every trigger is logged with its outcome (`delivered`, `logged_only` or `cooldown`) in every group condition. The rules module is pure and is shared with the seed.
- **Support in groups:** the support rules read every member's events on the group's clock, from when the group formed. The limits apply to the group, a delivered hint goes to every member, and each member's own browser logs `hint.shown`, the rating and the closing. The support poll is unchanged.
- **Researcher side:**
  - **Conditions tab:** group size (1 for solo, or 2–4) and, for groups, chat, roles with their swap time, and explain-before-run and turn-taking with their numbers, each shown to students or logged only. Once a condition has groups, a Groups section sets how groups form and the wait limit.
  - **Participants tab:** with teams, codes come in teams of the group size, and the list, CSV and printed slips show each code's team.
  - **Groups tab:** one row per group with its scheduled session, condition, members, formation, length, status and tasks solved.
  - **Group page** (`/researcher/studies/<study>/groups/G001`):
    - a member summary with each member's counts and their share of typing, deletions, runs, failed runs, messages and minutes as driver;
    - a timeline on the group's clock with shared lanes for tasks, chat, prompts and support, and a lane per member for typing, runs and time apart. A member who answered check-ins or rated hints also gets a self-reports lane.
    - the chat transcript and every member's events. Viewing a group is audited.
  - **Session page:** a member's session links to its group and gains a Group lane: forming, chat, prompts, and time apart from the group.
  - **Data quality:** each member's time apart from the group, and a `started_alone` flag. Active now lists the waiting room and links running sessions to their groups.
- **Data lifecycle:** a withdrawn member's own events are deleted, and the group keeps them listed as withdrawn. The shared code stays until every member has withdrawn; then the sweep deletes the group and its document. When a study's retention period ends, its groups are deleted too.
- **Export additions:**
  - `groups.csv`: one row per group.
  - `group_members.csv`: one row per member who has not withdrawn, with their counts and shares of the group's total.
  - `session_summary.csv` gains the group, chat messages, prompts shown and whether the session started alone.
  - `participants.csv` gains the team, and there is one CSV per new event type. All are in the data dictionary.
- **Seed:** a second demo, "Demo: pair programming" (join code `TEAM22`, course mode, one session of 3 tasks, random formation):
  - Conditions "Pairs" (chat on, scripts logged only) and "Pairs with scripts" (roles every 5 minutes, explain-before-run and turn-taking shown), in balanced blocks.
  - 19 synthetic participants: 9 pairs, and one participant who worked alone after waiting 5 minutes. In one pair a member leaves after the first run of task 2.
  - Members take turns typing, run their code through the task harness and chat with canned lines. Their edits go through the server's edit recorder and the prompts come from the real script rules.
  - The Phase 2 demo is unchanged.
- **Tests:**
  - 611 unit and integration tests (Vitest: shared 178, tasks 29, web 192, API 212). They cover the edit recorder (with a rebuild test of random concurrent edits), the script rules, the waiting room, support over a group's events, the Monaco binding, live login and rooms with real sockets, the group pages, the export rows and the seeded pairs.
  - 8 Playwright tests. Two are new:
    - Two students wait for each other, type into one document, undo only their own typing, see each other's run solve the task, move tasks together, and one carries on after the other finishes.
    - The "done when" flow:
      1. A researcher sets up a pair condition with roles every minute, explain-before-run and turn-taking shown.
      2. Two students pair up. They type and chat both ways, get the roles, turn-taking and explain-before-run prompts, solve the task with "Run now" and swap roles.
      3. The researcher opens the group page and downloads the export. Every `code.edit`, `code.run` and `chat.message` names the right participant, and every script has `script.trigger` rows in both sessions. The headers of `groups.csv` and `group_members.csv` match the data dictionary.

### Changes from the plan

- How groups form and the wait limit are set in the Conditions tab, next to the assignment, not in the Setup tab: they matter only once a condition has groups.
- "Start on my own" is a message on the live connection, not `POST /sessions/:id/alone`. The `waiting` message carries the server's time, so the wait shows correctly when the student's clock is off.
- The researcher API is `GET /studies/:id/groups`, `GET /studies/:id/groups/:code` and `GET /groups/:id`, each returning the group with its summary and events together, instead of `GET /groups/:id` and `GET /groups/:id/events`.
- `script.closed` has a fifth reason, `replaced`: a newer prompt of the same script took its place.
- Members joining or leaving the live connection show as "apart" time on each member's lane, not as markers in a shared lane.
- Active now reads the waiting room from the sessions' `groupState`, so it does not depend on the API process that holds the sockets.
- Decision 4 asked for one sentence in the consent template. Instead Tunnelma shows that sentence itself, on the consent screen of any study with group conditions and before a group member withdraws, so it does not depend on the researcher's text. `GET /join/:code` gains `groupWork` for this.
- Once every member has withdrawn, the sweep deletes the group itself, not only its shared document: nothing in it belongs to anyone who stayed.
- In the pair demo, check-ins are off and support is "none", so it shows collaboration on its own. The Phase 2 demo covers check-ins and hints.
- The live connection keeps the last few prompts that arrive before the task view listens and hands them over when it does (found by the end-to-end test: the first role assignment came as the group formed and was lost).

### Not done

- Nothing planned for Phase 3 is left open. As the plan says, these are out of scope: groups formed by students with a group code, read-only navigators, hints over the WebSocket, watching a group's editor live, `llm` hints for groups (Phase 4), and several API processes (Phase 5).

### Known issues

- Edits made offline are shared when the connection comes back, but a reload while still offline loses them: the shared document is not stored in the browser.
- The role-swap clock (minutes with someone connected) lives in the room, so an API restart starts it again. Cooldowns and the turn-taking window are rebuilt from the stored events.
- A prompt reaches a member who reconnects within a minute of it; after that it is only in the data.
- Chat is free text. Participants may type names or other personal details; the student panel asks them not to, and there is no automatic filtering.
- Rooms live in one API process ([ADR 0013](adr/0013-live-connection.md)).

## Phase 2: Studies over time

Status: built on branch `phase-2` on 2026-12-12 and merged into `main` (PRs #4 and #5). Plan approved on 2026-12-11 ([plans/phase-2.md](plans/phase-2.md)). Decisions in [ADR 0008](adr/0008-returning-participants.md) (returning participants), [ADR 0009](adr/0009-support-engine.md) (support engine), [ADR 0010](adr/0010-tasks-in-the-database.md) (tasks in the database) and [ADR 0012](adr/0012-readable-links.md) (readable links), and the [biometrics note](ethics/biometrics.md), marked "to be confirmed with the university's data protection officer".

### Done

- **Shared schemas:**
  - Task sets, support rules, the schedule, questionnaires (items, templates and scoring), the audit log and data quality.
  - Event schema 1.1.0: `support.trigger`, `hint.shown`, `hint.rated`, `hint.closed` and `questionnaire.response`. The envelope gains `pageLoadId` and `seq` (numbered per page load) and `source` (`client` or `server`).
- **Tasks in the database** ([ADR 0010](adr/0010-tasks-in-the-database.md)):
  - `tasks` and `taskVersions`; the bundled tasks move to one YAML file each, with example tests and 2–3 scripted hints, and are imported on first start.
  - The task and task-set API, with YAML import and export.
  - The task library: search and filters, the editor (Markdown preview, Monaco code fields, ordered hints, reference solution), "Test this task", a preview as students see it, the version list, the studies that use each version, duplicate, archive and delete.
  - Task set pages: create, order, archive, YAML.
- **Study tabs:** Setup, Schedule, Conditions, Questionnaires, Participants, Sessions, Data quality and Activity.
  - **Schedule:** sessions with a task set, an optional opening date and a minimum gap. Task versions are fixed when the study opens; switching to newer ones is an explicit, audited action.
  - **Conditions:** `none` or `scripted` support with its rules and limits; fixed (apart from names) once the study opens. Assignment at random, in balanced blocks or chosen in advance; test participants draw from their own blocks.
  - **Participants:** the list with condition, sessions done, consent and withdrawal; personal codes in bulk (CSV and printable slips); withdrawing a participant on their behalf after typing their code.
- **Returning participants** ([ADR 0008](adr/0008-returning-participants.md)): a personal code shown once at first join, login with it, a progress page ("session 2 of 3", when the next opens), and the browser forgets the participant after each session.
- **Support engine** ([ADR 0009](adr/0009-support-engine.md)):
  - Rules on the server (`failed_runs`, `idle_after_error`, `checkin_answer`) with a grace period, a cooldown and a limit per task, the same in every condition.
  - Every trigger is logged as `support.trigger` with its outcome. The browser polls every 5 s in every condition.
  - Students get a hint card with "Why am I seeing this?", Helpful / Not helpful, and a close button.
- **Questionnaires:**
  - A builder with scale, choice and free-text items, required items, subscales and reverse scoring.
  - Templates: NASA-TLX (raw) and technology acceptance (placeholder wording to replace).
  - Asked before a session, after it, or after the last one. Answers are stored by the server as `questionnaire.response`; a change after the study opened, or after anyone answered, makes a new version.
- **Data lifecycle:**
  - Withdrawal from the progress page or "What's being recorded", or by a researcher. The data leaves views and exports at once, and a sweep every 10 minutes deletes it; the participant row and consent record stay, marked withdrawn.
  - Retention: a closed study's participant data is deleted when its period ends, with a warning on the study page from 14 days before.
- **Audit log:** viewing a session, exporting, making codes, withdrawals and changes to studies, conditions, questionnaires, tasks and task sets, plus deletions by the system. The Activity tab shows a study's log; admins see the whole log.
- **Data quality:** per session, events received and the share expected (from `seq`), rejected events, the longest silence, time hidden and offline, reloads, clock offset and spread, upload delay and check-ins, with flags. An "active now" panel lists the sessions running.
- **Timeline:** a Support lane (triggers, hints, ratings) and questionnaire answers in the renamed Self-reports lane.
- **Export additions:** `session_summary.csv` (one row per session, for comparing conditions), `schedule.csv`, `task_versions.csv`, `tasks/<id>@<version>.yaml`, and the questionnaire codebook, answers (long format) and subscale scores. Withdrawn participants' sessions, events and answers are left out.
- **Readable links** ([ADR 0012](adr/0012-readable-links.md)):
  - Studies and task sets have a slug made from the title, such as `/researcher/studies/demo-introductory-python` and `/researcher/task-sets/demo-1-basics`. A draft's slug follows its title; it is fixed once the study opens. Migration `2026-12-003-slugs` gives existing data slugs.
  - Sessions sit under their study: `/researcher/studies/<study>/sessions/P001-1`, with `-a2` for a later attempt. The old `/researcher/sessions/<id>` page is removed.
  - Students' pages use the slug (`/study/<slug>/session`). Old links with an id still open and are replaced with the slug. The API keeps ids for every change; exports keep ids, and the zip is named `tunnelma-<slug>-<date>.zip`.
- **Seed:** the demo study now has two conditions ("No support", "Scripted hints") in balanced blocks, three sessions of 3, 2 and 2 tasks, NASA-TLX after each finished session and the acceptance questionnaire at the end.
  - 16 synthetic participants. Five drop out early, one session times out and is tried again, and one participant withdraws and has their data deleted (with the audit entries).
  - Triggers and hints come from the API's own rules module, replayed at the browser's 5 s poll; ratings and closing follow the participant's profile.
  - Events carry `pageLoadId` and `seq`, so the Data quality tab has coverage for the demo.
- **Tests:**
  - 469 unit tests (Vitest: shared 135, tasks 29, web 153, API 152).
  - 6 Playwright tests:
    - the Phase 2 "done when" flow: a task with a hint, a task set, a study with "No support" and "Hints", three sessions and NASA-TLX, a test code per condition; each test participant does all three sessions (a hint after three failed runs in "Hints", none in "No support"); the export has six linked sessions, one task version, `logged_only` and `delivered` triggers, and CSV headers that match the data dictionary;
    - withdrawal during a session, after which the export has no sessions or events for that participant;
    - the Phase 1 flow and the task library, updated for the new demo.

### Changes from the plan

- `questionnaire.response` is made by the server (`POST /sessions/:id/questionnaires`), not logged by the browser. The answers are checked against the version shown and stored once per session and questionnaire, and they can be sent after the session has ended.
- There is no `GET /questionnaire-templates`: the templates are in `packages/shared`, which the web app imports.
- A questionnaire change makes a new version once the study has opened **or** anyone has answered the current version (the plan said only "after the study opens"). A questionnaire with answers can't be deleted.
- Questionnaires after a session are due only after a **finished** session (every task solved), only if the questionnaire existed when it ended, and only until the next session starts. While one is due, starting the next session answers 409 `questionnaire_pending`, and the progress page asks it first.
- Withdraw is on the progress page and in "What's being recorded"; the task view has no separate participant menu.
- The audit log is ordered and paged by id (UUIDv7 made from the entry time).
- The "active now" panel has its own endpoint, `GET /studies/:id/live`, polled every 10 s while visible.
- The "tested" mark of a task moves to a new version when the starter code, tests and solution are unchanged (found by the end-to-end test: the browser lost its check result when the editor reloaded after "Create task").
- The withdraw confirmation is its own dialog, opened after "What's being recorded" closes (found by the end-to-end test: as a dialog inside a dialog, it closed both).
- In the seed, support is laid over sessions that were already simulated: hints do not change what the simulated participant does next.
- Readable links (ADR 0012) were added after the plan, on request, together with the violet brand and Google Sans (ADR 0011).
- The seed's demo now writes audit entries, and `--reset` removes the audit entries of synthetic studies.
- API tests get more time (60 s for setup, 30 s per test), because `pnpm check` runs every package's tests at once.
- Playwright runs one test at a time. Side by side, the tests timed out while the dev servers compiled each page on its first visit, and they share the seeded demo study.

### Not done

- Nothing planned for Phase 2 is left open.

### Known issues

- Withdrawing from the progress page can't remove events that an earlier page load left queued in this browser; they are never accepted, as the token is refused.
- Coverage can't see events lost at the very end of a page load, only gaps in the numbering. `events_lost` and `no_clock_sync` are flagged only for ended sessions.
- Time-based support rules fire only while the page polls, so not while it is hidden or offline.
- The end-to-end tests need ports 3000 and 4000, so `pnpm dev` must be stopped first (Next.js allows one dev server per app folder).

## UI refresh (between Phase 1 and Phase 2)

Status: built on branch `phase-1` on 2026-12-11 and merged into `main` (PR #3). Decisions in [ADR 0006](adr/0006-visual-design.md) and, for the task view, [ADR 0007](adr/0007-dark-task-view.md).

### Done

- **Theme:** light, in the "Aurora violet" palette since ADR 0011 (primary `#6D3FE8`, a blue–violet–pink brand gradient, accent `#F59E0B`, text `#0F172A`, background `#F8F7FC`), in Google Sans served from the app. Before that it was "Focus indigo" (primary `#4F46E5`, background `#FFF7ED`). The old stylesheet followed the system's dark mode. The task view has a dark "focus" theme (see below). Styles are split into six files in `apps/web/src/styles/`; animations are CSS only and respect reduced motion.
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

Status: built on branch `phase-1` on 2026-12-11 and merged into `main` (PR #2). Plan approved on 2026-12-11 ([plans/phase-1.md](plans/phase-1.md)).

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
- Forwarding WebSocket connections through the web server is untested (relevant from Phase 3, see ADR 0002). Settled in Phase 3: it works ([ADR 0013](adr/0013-live-connection.md)).
- TypeScript is pinned to 6.0 until typescript-eslint supports a newer version.
- A VS Code extension writes telemetry scripts into `.github/modernize/`. They are kept out of git, lint, format checks and the Docker build context.
