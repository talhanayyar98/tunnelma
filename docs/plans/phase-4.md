# Phase 4 plan: adaptive support and optional ML

Goal (BUILD_SPEC §7): a lab-mode study can run with webcam features, a course-mode study can run with non-biometric estimates only, and a test proves that the API rejects biometric events in course mode. Generated (LLM) hints pass tests for the rules in BUILD_SPEC §6.4: no full solution gets through the output check, no personal data or reference solution appears in a prompt, the scripted fallback works when the model times out, and every hint appears in the export with its prompt, reply, model and prompt version.

Phase 3 is merged into `main` (PRs #6 and #7). This plan changes the data model (§5) and needs your decisions (§11), above all the LLM provider and its key, and how the Python service and the API talk. The data protection officer has not yet answered the questions in the [biometrics note](../ethics/biometrics.md); decision 5 says what the plan assumes meanwhile.

## 1. Overview

Three parts, each ending at a review point:

| Part | What | Mode |
| --- | --- | --- |
| A. Generated hints | The `llm` support type: provider, prompt, output check, fallback, limits, logging, export | Both |
| B. State estimation | `services/ml`, the course-mode model, estimates on the timeline, an optional support rule | Both |
| C. Lab signals | Webcam and mouse features, the lab-mode model | `lab` only |

Parts A and B need no camera. Part C's code loads only in lab studies, after consent.

## 2. Generated hints

### How a generated hint comes about

1. Support rules fire as today, with the same limits: grace period, cooldown and hints per task. The cooldown is the spec's "at most one hint per N minutes", per participant or, in a group, per group.
2. In an `llm` condition, a trigger that may give a hint starts one generation. Its record in `generatedHints` is keyed by the hint id, so two polls, or two group members polling at once, never start two.
3. The API builds the prompt (below), calls the provider and checks the reply. A reply that fails the check is asked for once more, with the reason added to the prompt; after that the hint falls back.
4. Every attempt is stored as an `llm.call` event: in the participant's session, or in every member's session with one `callId`.
5. The next support poll returns the hint, as for scripted hints, so it appears about 5 s after the reply. The network traffic stays the same in every condition.
6. **Fallback**, in this order: the task's next scripted hint, then the condition's general hints, then a fixed neutral hint that belongs to the prompt version ("Read the last error message again. Which line does it point to, and what does that line do?"). `hint.shown` records which one, and why the generated hint was not used: `timeout`, `rejected`, `error`, `budget`, `paused`, `not_configured`, or `interrupted` (still pending when the API restarted).

### What the model is sent

| Sent | Never sent |
| --- | --- |
| The task's title and description | Participant, session, study or group ids, codes and colour names |
| The current code (the last snapshot, or the shared document in a group), cut to 8,000 characters | Check-in answers, estimates and signals |
| The latest Python error (type, message, line), or up to three failed tests with the messages the student sees | The reference solution and the hidden test code |
| What led to the hint, in neutral words: "several runs failed in a short time", "the code has not changed for a while after a failed run", or "the student may be stuck" for the check-in and estimate rules, so the answer is not revealed | Chat messages |
| One student or a group, and the reply language |  |
| The hints already given on this task, so the next one does not repeat them |  |

Students may write personal details into their code, such as their name in a comment. The code is sent as written (risk 2).

### The prompt

- One system prompt per version, kept in the repo (`apps/api/src/services/llm/prompts/hint-v1.ts`), with a solo and a group variant. It asks for 1–3 sentences that guide, often a question, never code or the solution. The group variant addresses the group and asks them to talk it through.
- Versions are added, never edited: a test compares each released version with its recorded SHA-256. Every `llm.call` stores the version and the hash, and the export includes the text of each version the study used.
- Temperature from the study (default 0.2), output capped at about 200 tokens, thinking turned down as far as the model allows.

### Output check

`check.ts` is a pure function. It rejects a reply that:

- is empty, longer than 400 characters or longer than 3 sentences;
- contains a fenced code block, or inline code longer than one line or 40 characters;
- has more than one line that looks like Python (`def`, `for`, `return`, assignments and so on);
- repeats the reference solution: any non-trivial line of it, or a high share of its token sequences. The comparison happens on the server; the solution is never sent.

A corpus of bad replies for every demo task must all be rejected: the solution with and without fences, the fix spelled out with code in prose, very long answers. A set of good hints must pass. A filter cannot catch a solution described in plain words; researchers review hints with "Try a hint" and in the export (risk 1).

### Providers and keys (decisions 1–3)

```ts
interface LlmProvider {
  readonly id: 'gemini' | 'openai_compatible' | 'fake';
  generate(request: LlmRequest): Promise<LlmReply>; // text, model version, tokens, finish reason
}
```

- `gemini`, the default, with `@google/genai`. From the tutor: a time limit per attempt, and one retry, only on 429 or 5xx and only after a quick failure.
- `openai_compatible`: plain `fetch` to a `/v1/chat/completions` endpoint, for a local model (Ollama, vLLM) or an EU-hosted service with that API.
- `fake`: canned replies for tests and the end-to-end run. A marker in the student's code chooses its behaviour (a good hint, a full solution, too slow). It is active only with `LLM_FAKE=true`, and the dashboard labels it.
- Keys live only in the API's environment (`GEMINI_API_KEY`, `OPENAI_COMPAT_BASE_URL`, `OPENAI_COMPAT_API_KEY`), read by the config schema at start. They never reach the database, the browser, logs, exports or the audit log. Docker Compose passes them through from the shell or the root `.env`. The dashboard shows only which providers are configured.

### Study settings

Provider (configured ones only), model id (pinned; default from `GEMINI_MODEL`), prompt version, temperature, reply language (English or Finnish), time limit (default 10 s) and an optional token budget. They are fixed once the study opens, and the export's `study.json` records them.

**Pause generated hints** can be switched in an open study, and the switch is audited. Hints then fall back, logged as `paused`. This is how a study turns the LLM off part-way, for example during a provider outage.

### Student side

- Generated hints use the hint card, with "Why am I seeing this?", rating and dismiss, plus a small "Written by AI" line (decision 8).
- "What's being recorded" in `llm` conditions adds: "To write hints, the task, your code and your last error are sent to <provider>. Nothing that identifies you is sent." The consent template gets the same sentence for studies with an `llm` condition.

### Researcher side

- **Conditions tab:** "Generated hints" becomes selectable.
- **Setup tab:** a "Generated hints" section with the settings above, the text of the chosen prompt version, and **Try a hint**: pick a task, edit sample code and an error, and see the prompt exactly as sent, the raw reply, the check's verdict and the hint. Trials are audited and counted in the usage, but not stored as participant data.
- **Study page:** a usage card with calls, fallbacks by reason, tokens in and out per day, and the budget left. Tokens, not euros: prices change and differ per contract.
- **Timelines:** generated hints in the hints lane; selecting one shows its prompt, reply, model, prompt version, latency and check.

### Export

- The `llm.call` event file: one row per attempt, with the prompt and the reply.
- `hints.csv` (new): one row per hint given, with session, participant, group, trigger, rule, reason, task, kind, text, fallback, model, prompt version, prompt, reply, latency, rating and how it closed. The spec's "every hint appears in the export" is tested on this table.
- `prompts/hint-v1.md`: the system prompt of each version the study used.

## 3. State estimation and `services/ml`

### What comes from the tutor (REUSE_PLAN §3.7)

| From the tutor | In Tunnelma |
| --- | --- |
| Inference API: health and inference endpoints, input shape and finiteness checked, model info in every reply | Kept, with features by name instead of by position |
| Weights always loaded with their scaler; startup fails on a mismatch | Kept, as one JSON file per model (weights, scaler, features, labels). No pickle. |
| Preprocessing: `log1p` on heavy-tailed counts, standardisation saved with the model | Kept |
| Training: check-ins as labels, only data from before the check-in appeared, cross-validation split by participant, baselines, seeded runs, HTML report | Kept; reads a Tunnelma study export |
| API client with a short time limit that falls back to "unknown" | Kept |
| LSTM (torch) | Dropped (decision 6). On the tutor's data it scored 0.41 macro-F1 against 0.39 for logistic regression, and Tunnelma has no real data yet. |
| Trained weights, A/B report, MongoDB access | Dropped, as the reuse plan decided |

### The course-mode model (`course-v1`)

Features, computed by the API from task-level events, for the task on screen:

| Feature | From |
| --- | --- |
| Minutes on the task | `task.open` |
| Runs, failed runs and runs with a Python error, in the last 5 minutes | `code.run`, `code.error`, `test.result` |
| Failed runs in a row | `code.error`, `test.result` |
| Share of tests passed in the last run, and the best share so far | `test.result` |
| Whole minutes since the last run (up to 10) | `code.run` |
| Whole minutes without editing since the last failed run (0 under a minute) | `code.edit` (only whether an edit happened), `test.result` |
| Minutes of the last 5 with any edit | `code.edit` (only whether an edit happened) |
| Minutes of the last 5 with the tab hidden | `page.state` |
| Hints given on this task | `support.trigger` |
| The last check-in answer in the last 15 minutes (one column per option) | `checkin.response` |

- Time is counted in whole minutes, so no timing finer than a minute enters the model. This is the assumption about the officer's question 2 (decision 5). If the answer is stricter, one constant changes and the model is retrained.
- No amounts typed, no keystroke timing, no mouse, no signals. The officer's question 5 (amounts typed) therefore does not affect the model.
- **Label:** the next check-in answer, `struggling` (frustrated or confused) or `not_struggling` (any other answer). Dismissed and expired check-ins are left out. Features use only events from before the check-in appeared.
- **Model:** logistic regression with standardisation. Evaluated with 5-fold cross-validation split by participant, against two baselines: always the most common answer, and the last check-in answer.
- **Data:** the seed's synthetic sessions, whose hidden strain drives both behaviour and check-in answers. So `course-v1` shows that the pipeline works; it says nothing about real students. The model card, the dashboard and every estimate say "synthetic". Researchers retrain it on their own pilot data with the same scripts.

### How the API uses estimates (decision 7)

- A study setting, **State estimation**: off (the default) or a model. A course study can choose only course models; the API refuses a lab model there.
- While a session's tasks are on screen, the support poll asks for an estimate at most once a minute. The API computes the features and calls the ML service with a 2 s time limit. The result is stored as a `state.estimate` event with the model, state, probability and the feature values sent. If the service is down, the state is `unknown` and the error is recorded.
- Students never see estimates. Researchers see them in an Estimates lane on the timeline.
- **A new support rule, `estimated_state`:** fires after N estimates in a row (default 2) at or above a probability (default 0.7), with the same limits as the other rules. Its reason reads "An estimate from your recent runs and check-ins suggested you might be stuck", and in lab studies "…runs, check-ins and camera". It is off by default and, in this phase, for solo conditions only. This is where the tutor's webcam-driven hints move to: one rule in the support engine, logged like the others.
- In group sessions, estimates are made per member, from the group's runs and the member's own check-ins, and are only logged.

### The service

- Python 3.13, FastAPI and numpy; scikit-learn for training only. Managed with uv (`pyproject.toml`, `uv.lock`), with ruff and pytest.
- `GET /health`, `GET /v1/models` (id, mode, features, labels, data, version), `POST /v1/estimate` (model, mode, features by name). It refuses a model of the wrong mode, and any missing, extra or non-finite feature.
- No database access and no state (decision 4). Training reads a study export, so withdrawn participants, whom exports leave out, never end up in training data.
- Docker Compose gets an `ml` service that only the API can reach (no published port). `pnpm dev` stays as it is; `pnpm ml:dev` starts the service with uv. Without the service, estimates are `unknown` and everything else works.
- CI gets a pytest job.

### The guard (the spec's "a test must fail")

The course-mode features are an allowlist in `packages/shared` (`ml/features.ts`), generated into `services/ml/app/features.json`; CI checks that the copy is current, as for the data dictionary.

1. **pytest:** the service refuses to load a course model with any feature outside the allowlist, and refuses an estimate for a course model that includes a keystroke-timing or mouse feature (such as `keyIntervalMean` or `mouseTravel`). The shipped `course-v1` is checked as well.
2. **pytest:** training in course mode refuses a dataset with such a column.
3. **Vitest:** the course feature extractor gives identical features when `signal.*` events are added, or when the edits inside each minute are moved around at random. Its output cannot depend on typing timing or the mouse.
4. **Vitest:** no name in the allowlist matches keystroke, typing, mouse, pointer, face, gaze, blink or head patterns.
5. **Vitest:** the API's ML client refuses to ask a lab model for a course study.

### Model cards

`services/ml/models/<model>/MODEL_CARD.md` for `course-v1` and `lab-v1`: intended use and uses it is not for (decisions about students, grading); data (synthetic, with the seed version); features; label; validation (cross-validated scores against the baselines, the confusion matrix); limitations; how to retrain. The training report (HTML) is the evidence behind each card.

## 4. Lab mode: webcam and mouse features

Ported from the study kit as the reuse plan decided (§3.1, §3.2). The code loads only in a lab study that enables the signal, for a participant who agreed to it, by a dynamic import after consent. In course mode it is never requested, and an end-to-end test checks the network for it.

- **Webcam:** MediaPipe Face Landmarker in a worker; the kit's egress guard, which stops MediaPipe contacting Google; the model and wasm self-hosted and checked by SHA-256 (`apps/web/scripts/face-assets.mjs`, also run in the Docker build); the quality metrics. A camera check follows consent. If the camera fails, the session goes on without it and data quality notes it.
- **Mouse:** pointer events on the session clock, with areas for the task text, the editor and the output.
- **Windows:** both are summarised every 5 s (decision 9) into `signal.face` and `signal.mouse` events.
  - Face, by default: share of frames with a face, eye openness, blinks, gaze position and spread, head pose and movement, brightness, frames and inference time. Blendshapes stay off unless the researcher turns them on.
  - Mouse: travel, mean speed, clicks, idle share, time per area.
  - Never images, landmarks or video.
- **Privacy test:** a lab session with Chromium's fake camera. Every request and all browser storage are scanned for image data, and any origin other than Tunnelma's fails the test.
- **Content Security Policy** on the task page of lab studies: own origin only, wasm allowed.
- **Lab model `lab-v1`:** the course features plus the last minute of face and mouse windows (means and spread), logistic regression, trained on the synthetic lab demo below. Typing timing is not captured (decision 10).
- **Data quality:** signal coverage per session: windows received against those expected, and the share with a face.
- **Seed:** a third demo study, "Demo: lab session" (lab mode, webcam and mouse on). Its synthetic sessions have face and mouse windows driven by the same strain as their runs and check-ins.

## 5. Data model changes (need your approval)

| Collection | Change |
| --- | --- |
| `studies` | Added `llm`: provider, model, prompt version, temperature, language, time limit, token budget, `paused`; empty when no condition gives generated hints. Added `estimation`: a model id, or empty. Both are fixed once the study opens, except `llm.paused`. |
| `conditions` | `support.type` may be `llm`. New rule kind `estimated_state` (`minProbability`, `inARow`). |
| `generatedHints` **new** | `_id` = hint id, `triggerId`, `studyId`, the session or group, `status` (`pending \| done`), `kind`, `text`, `fallback`, `callIds`, `createdAt`, `doneAt`. Deleted with the participants' data (withdrawal, retention). |
| `events` | The new types below. |

Migration `2026-12-005-llm-and-estimation` sets empty `llm` and `estimation` on existing studies, idempotent like the others.

### Event schema 1.3.0 (a minor bump: new types and optional fields)

| Type | Made by | Payload |
| --- | --- | --- |
| `llm.call` | server | `callId`, `hintId`, `triggerId`, `attempt`, `provider`, `model`, `modelVersion` (as the provider reports it), `promptVersion`, `promptSha256`, `temperature`, `prompt` (the message as sent), `reply`, `check` (`passed` or the reason), `latencyMs`, `inputTokens`, `outputTokens`, `error` |
| `state.estimate` | server | `estimateId`, `taskId`, `model` (id, version, synthetic), `state` (`struggling \| not_struggling \| unknown`), `probability`, `features` (name to value), `latencyMs`, `error` |
| `signal.face` | browser, lab | One 5-s window (§4) |
| `signal.mouse` | browser, lab | One 5-s window (§4) |
| `hint.shown` | browser | `kind` adds `llm` and `generic` (the fixed neutral hint); new `fallback`: why a generated hint was replaced |
| `support.trigger` | server | `rule` adds `estimated_state` |

The API keeps refusing `signal.*` events in course mode and without consent, now for valid payloads too. Events of schema 1.0–1.2 stay valid.

## 6. API (all under `/api`, validated with Zod, errors in the `ApiError` shape)

| Who | New or changed |
| --- | --- |
| Student | Nothing new: hints come through the support poll, signals through `POST /events`. |
| Researcher | `GET /llm/providers` (configured providers and default models, never keys), `GET /llm/prompts` (versions and texts), `POST /studies/:id/llm/try` (audited), `GET /studies/:id/llm/usage`, pausing through `PATCH /studies/:id`, `GET /ml/models` (the service's models and their cards). Studies and conditions take the new settings. |
| ML service (internal) | `GET /health`, `GET /v1/models`, `POST /v1/estimate`. |

Roles stay as they are: researchers edit settings and try hints; viewers see the usage and the model cards.

## 7. Files and dependencies

```
packages/shared/src/  llm.ts, ml/features.ts, events/{llm,estimate,signal}.ts, export rows (hints)
apps/api/src/         services/llm/ (provider, gemini, openai-compatible, fake, prompts/, prompt, check,
                      generate, usage), services/ml/ (features, client, estimates),
                      support engine and rules, routes/llm.ts, export additions
apps/api/scripts/     ml-dataset.ts (export to training table), seed/lab.ts
apps/web/src/         lib/signals/ (face/, mouse, windows), components/lab/CameraCheck.tsx,
                      researcher: generated-hints settings, try a hint, usage, estimation, Estimates lane
apps/web/scripts/     face-assets.mjs
apps/web/e2e/         llm-hints, estimates, lab-signals (with the privacy scan)
services/ml/          pyproject.toml, uv.lock, Dockerfile, app/, training/, models/{course-v1,lab-v1}/, tests/
docs/                 ADR 0015 (generated hints), ADR 0016 (state estimation and the ML service),
                      ADR 0017 (webcam and mouse features), ethics/biometrics.md, ethics/generated-hints.md
```

**Dependencies**, checked against the registry and pnpm's release-age rule when added:

- `@google/genai` (Apache-2.0) in the API.
- `@mediapipe/tasks-vision` (Apache-2.0) in the web app, pinned at the kit's 1.2.3 until a newer version passes the network check.
- Python: `fastapi`, `uvicorn`, `numpy`, `pydantic`; `scikit-learn` for training; `pytest`, `httpx` and `ruff` for development. No torch.

## 8. Tests

- **Unit (Vitest):**
  - the prompt builder, on a session where every id, code, colour name, check-in answer, estimate, chat message and the reference solution is a unique marker string: no marker may appear in any prompt;
  - the output check corpus; the fallback order and reasons; one generation per trigger, also when two members poll at once; budget and pause;
  - the providers against a stub HTTP server: time limit, retry on 429, no retry on 400, empty reply;
  - prompt versions unchanged;
  - the feature extractor's values and the invariance test; the `estimated_state` rule; signal windows.
- **API integration** (real MongoDB):
  - a generated hint delivered through the poll with the fake provider;
  - fallback on a timeout, a rejected reply and a missing key;
  - `llm.call` stored per attempt and per group member;
  - withdrawal deletes generated hints and calls;
  - `signal.face` and `signal.mouse` refused in course mode and without consent, accepted with consent in lab mode;
  - the ML client with the service down.
- **pytest:** model loading and its checks, the estimate endpoint, the guards in §3, training on a small fixed dataset (seeded, so deterministic), the shipped models.
- **End-to-end:**
  1. **Generated hints** (course study, fake provider): failed runs bring a generated hint with "Why am I seeing this?" and "Written by AI", and the student rates it. A reply that is a full solution twice falls back to the task's scripted hint; a provider that is too slow falls back after the time limit. In the export, `hints.csv` has every hint with its prompt, reply, model and prompt version, and no prompt contains the participant's code, ids or the reference solution.
  2. **Estimates** (course study with `course-v1`; the test setup starts the ML service): `state.estimate` events appear on the session timeline, and the browser never requests the face or mouse code.
  3. **Lab signals** (lab study, Chromium's fake camera): after consent, `signal.face` and `signal.mouse` events arrive and `lab-v1` estimates appear; the privacy scan passes. A participant who declines gets no signal code.
- The Phase 1–3 end-to-end tests stay as they are.

## 9. Order of work (each step one or more small commits, on branch `phase-4`)

1. Shared schemas: event schema 1.3.0, the LLM and estimation settings, the new rule, the `hints.csv` rows. Regenerate the dictionary and add the migration.
2. The LLM providers, prompt v1, the output check, generation and fallback in the support engine, `llm.call` logging.
3. The student and researcher side of generated hints, usage, "Try a hint", the export, end-to-end test 1. **Review point A:** generated hints work end to end (it can be a PR of its own).
4. `services/ml`: the uv project, the service, model files, the guards, pytest, Docker and the CI job.
5. The course feature extractor, the dataset script, training and its report, `course-v1` and its card; the ML client, `state.estimate`, the `estimated_state` rule and the Estimates lane; end-to-end test 2. **Review point B.**
6. Lab: the face and mouse ports, windows, assets, camera check, CSP, the lab demo study, `lab-v1` and its card, end-to-end test 3 with the privacy scan.
7. ADRs 0015–0017, the ethics notes, README, PROGRESS and the data dictionary. Then stop for your review.

## 10. Risks

1. **A filter cannot prove that a hint gives nothing away.** The output check catches code and copied solution lines; a solution described in words gets through. The prompt, "Try a hint" and the logged replies are the other defences.
2. **Student code goes to a provider.** It may contain personal details, such as a name in a comment. With Gemini, Google processes it. Google's Gemini API terms have allowed prompts from unpaid use to be used to improve its products, with human review, with an exception for users in the EEA; the current terms need checking, and real studies should use a paid key either way. A local model through `openai_compatible` keeps the code on the university's servers. New question 8 for the data protection officer.
3. **Models retire.** Gemini 2.5 was retired in October 2026, and studies run for years. A study pins its model; if the model stops working, hints fall back (`error`) and the usage card shows it. Each call records the model version the provider reported.
4. **Synthetic models.** `course-v1` and `lab-v1` learn the seed's rules, not students. They are labelled as synthetic everywhere, and estimation is off by default.
5. **A new toolchain.** Python and uv in development, CI and Docker. The service is optional: Tunnelma runs without it.
6. **MediaPipe:** its metrics call to Google (blocked by the egress guard, re-checked on every version bump), the model download in CI (hash-checked), head-pose signs not yet verified (reuse plan risk 5). Chromium's fake camera shows no face, so end-to-end test 3 checks the pipeline, not the face features.
7. **Prompt injection.** A student can write instructions into their code. The model has no solution to give away and the output check still applies, but a hint could go off-topic.
8. **Size.** This is the largest phase. The review points let you stop after part A or B.
9. **The data protection officer's answers.** Questions 1, 2 and 5 matter here, plus the two new ones below.

## 11. Decisions needed

My recommendation is in brackets.

1. **LLM providers.** [Gemini with an API key by default, an OpenAI-compatible provider for a local or EU-hosted model, and a fake one for tests.] Gemini through Vertex AI in an EU region (in-region processing) needs a Google Cloud project to build and test against; it fits behind the same interface later.
2. **Keys.** [In the API's environment only, one per deployment, set by whoever runs the server; researchers choose among the configured providers.] Keys per study in the database would need encryption and key management (Phase 5).
3. **Default model.** [A pinned stable model id, with `gemini-3.5-flash-lite` as the candidate (stable, cheap, and the model the tutor used), confirmed against Google's model list when building; temperature 0.2.]
4. **How the Python service and the API talk.** [The API computes named features and calls the service over HTTP inside the Docker network; the service has no database access and keeps no state; training reads a study export.] The alternative, the service reading MongoDB itself, needs a second feature implementation in Python and database credentials in a second service.
5. **Coarse pauses (the officer's question 2).** [Until it is answered, assume that a pause of at least 60 s is coarse, and measure every time feature in whole minutes.]
6. **Models.** [Logistic regression for both models, stored as JSON, no LSTM and no torch; one label, struggling (frustrated or confused) or not.] An LSTM can come back if real data shows it helps.
7. **What estimates do.** [Logged once a minute in studies that turn estimation on. They give hints only through the `estimated_state` rule, off by default, and in solo conditions only in this phase.]
8. **Labelling generated hints.** ["Written by AI" on every generated hint.] It tells students which kind of support they get, but they would notice anyway, and it is honest.
9. **The reuse plan's open questions 3–5.** [5-s windows; the default face features without blendshapes; the LLM gets the context in §2, including the hints already given on the task.]
10. **Typing timing in lab mode.** [Not captured. The spec allows a lab model to use it but does not ask for it.]

New questions for the data protection officer, to be added to the ethics notes:

7. Is a state estimate made from task-level events acceptable in a real course when it only times hints, and does any AI Act obligation apply to it, for example the high-risk uses in education?
8. May the task text and a student's code be sent to an LLM provider outside the university (Google, for Gemini) when the consent text says so, a paid key is used and nothing identifying is sent?

**Not in this phase:**

- Gemini through Vertex AI (decision 1);
- costs in euros: the usage card counts tokens;
- the `estimated_state` rule in group conditions, and showing estimates to students;
- capturing typing timing (decision 10), and sequence models (decision 6);
- models trained on real data: the pipeline is ready, the data is not;
- hints over the WebSocket: the support poll stays;
- the small fixes outside the phases: tables in task prompts, leaving unsaved study edits, and the dark theme outside the task view.
