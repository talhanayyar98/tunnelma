# Reuse plan (Step 0.1)

Audit of the two projects in `reference/` and what Tunnelma takes from each. Written and approved 2026-12-11; the decisions are in §6.

In the tables, `TUTOR/` means `reference/Multimodal Adaptive AI Tutor/` and `KIT/` means `reference/Multimodal Study Kit/`. Target paths are proposals; each phase plan confirms them. "P1"…"P5" are the phases in `BUILD_SPEC.md` §7.

## 1. Summary

- **The study kit is the main source for Phase 1.** Its session clock, IndexedDB store, upload retry rules, consent record, self-report scheduler, timeline view and CSV encoder are tested (41 test files) and fit Tunnelma closely. Its transport (whole-session file bundles) does not: Tunnelma sends batches of events and deduplicates on `eventId`.
- **The tutor is the main source for Phases 2 and 4.** Block randomisation, support trigger rules, the Gemini wrapper, questionnaire scoring, the ML service contract, the training/evaluation method and the synthetic data generator are worth porting. The tutor has no automated tests, so everything taken from it gets new tests.
- **The webcam pipeline comes from the kit, not the tutor.** The kit's face package is a hardened rewrite of the tutor's: worker-based, blocks MediaPipe's calls to Google, checks the model's hash, computes iris features in pixel space, and has a privacy end-to-end test. The tutor's per-window aggregation is kept, fed by the kit's features.
- **Most of the product is new.** Neither project has a code editor, code runner, shared editing, WebSockets, researcher accounts, Zod schemas or LTI (see §4).
- **Some things must never be copied.** The tutor folder holds real participant data, trained weights derived from it, and `.env` files (see §3.14).

## 2. Corrections to `BUILD_SPEC.md`

| Spec says | Actually |
| --- | --- |
| `reference/multimodal-ai-tutor/`, `reference/multimodal-study-kit/` | `reference/Multimodal Adaptive AI Tutor/`, `reference/Multimodal Study Kit/` |
| LSTM microservice in TensorFlow | PyTorch (`torch>=2.4`, weights in `model.pt`) |
| MediaPipe FaceMesh | MediaPipe FaceLandmarker (Tasks API, 478 landmarks incl. iris), FaceMesh's successor |

## 3. Reuse table

### 3.1 Webcam features (lab mode only)

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Face feature extractors: iris position, eye openness, head pose from the transform matrix, blendshapes mapped by name, brightness | `KIT/packages/face/src/extract.ts` | Reuse as-is | Pure functions with unit tests (`KIT/packages/face/test/extract.test.ts`). Iris features are in pixel space and rotation-invariant, which fixes the tutor's distorted normalised coordinates on 4:3 frames. | `apps/web/src/lib/signals/face/extract.ts` · P4 |
| Face engine: worker first, main-thread fallback, one serial queue, rebuild once on the other delegate, frames normalised through a 2D canvas, strictly increasing timestamps | `KIT/packages/face/src/{engine,backend,worker-entry,engine-entry,protocol,camera}.ts` | Adapt | Already contains the tutor's hard-won fixes (Continuity Camera crash, wasm abort on concurrent init) plus worker isolation. Change its output to windowed features for Tunnelma's logger, and load it only in lab mode after consent (dynamic import). | `apps/web/src/lib/signals/face/` · P4 |
| Egress guard: in the worker, `fetch` reaches only the model and wasm; blocks MediaPipe's metrics endpoint | `KIT/packages/face/src/egress.ts` | Reuse as-is | MediaPipe Tasks 1.x posts usage metrics to `odml.pa.googleapis.com` with no opt-out. This guard keeps participants' IP addresses away from Google. | `apps/web/src/lib/signals/face/egress.ts` · P4 |
| Face quality metrics: effective fps, dropped frames, face-present ratio, inference time p50/p95 | `KIT/packages/face/src/quality.ts` | Reuse as-is | Supplies "signal dropouts" for the live monitor and data-quality view. | `apps/web/src/lib/signals/face/quality.ts` · P4 |
| Face options and feature switches (blendshapes, head pose, iris, landmark subsets) | `KIT/packages/face/src/options.ts` | Adapt | Keep the switches. Remove landmark export: re-identification risk and ~540 MB per 30 min. Default feature set: open question 4 in §6. | `apps/web/src/lib/signals/face/options.ts` · P4 |
| Self-hosted assets: copy wasm, download the model pinned by SHA-256, verify again in the browser | `KIT/packages/face/src/{cli,assets}.ts`, `KIT/packages/face/scripts/{build-assets,model}.mjs` | Adapt | Participants never contact a CDN or Google, and a swapped model is caught. Fold the CLI into one script. | `apps/web/scripts/face-assets.mjs`, output in `apps/web/public/face/` (git-ignored) · P4 |
| Privacy end-to-end check: scan requests and browser storage for image data; flag unexpected origins | `KIT/packages/face/e2e/{scan,harness,privacy.e2e.test}.ts` | Adapt | Turns "no raw video leaves the browser" into a test. | `apps/web/e2e/privacy.spec.ts` · P4 |
| Camera check screen and per-browser advice for a blocked camera | `KIT/packages/react/src/{camera-check.tsx,advice.ts}` | Adapt | Lab-mode setup needs it; the advice already covers Chrome, Firefox and Safari permission cases. | `apps/web/src/components/lab/CameraCheck.tsx` · P4 |
| Per-window eye aggregation: face presence, openness, blink rate, gaze dispersion, head movement | `TUTOR/frontend/lib/eyeSignals.ts` | Adapt | The kit emits a row per frame (up to 30 fps), too many for event batches. `signal.face` carries windowed summaries; feed this with the kit's features. | `apps/web/src/lib/signals/windows.ts` · P4 |
| Tutor's FaceMesh component | `TUTOR/frontend/components/WebcamFaceMesh.tsx` | Drop | Superseded by the kit's face package, which carried its lessons over. It also runs inference on the UI thread and patches the page's `console.error`. | none |
| Tutor's MediaPipe asset script | `TUTOR/frontend/scripts/copy-mediapipe-assets.mjs` | Drop | Superseded by the kit's version; downloads the model without a hash check. | none |
| Worker spike and benchmarks | `KIT/packages/face/spike/`, `KIT/benchmarks/` | Drop | Results are written up in `KIT/docs/face-worker.md` and `KIT/docs/benchmarks.md`; cite those instead. | none |

### 3.2 Mouse and page context

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Pointer capture: `event.timeStamp` on the session clock, areas of interest tagged by a data attribute | `KIT/packages/sensors/src/pointer.ts` | Adapt | Correct timestamps and areas of interest (task text, editor, output) are useful. Raw per-sample rows are not: too many events. Keep the listeners and areas; aggregate into windows. | `apps/web/src/lib/signals/mouse.ts` · P4 |
| Per-window mouse features: travel, mean speed, clicks, idle ratio | `TUTOR/frontend/lib/mouseSignals.ts`, `TUTOR/frontend/hooks/useMouseTracking.ts` | Adapt | The windowed summary is what `signal.mouse` should carry. Switch from `mousemove` and `Date.now()` to pointer events and the session clock. | `apps/web/src/lib/signals/windows.ts` · P4 |
| Page context: visibility, focus/blur, pagehide/pageshow, freeze/resume, online/offline | `KIT/packages/sensors/src/page.ts` | Adapt | Not biometric, so it also runs in course mode. It tells "student was in another tab" apart from "data was lost", which the data-quality view needs. Emitted as `page.state` (decision 2 in §6). | `apps/web/src/lib/logger/page-events.ts` · P1 |
| Keyboard timing | `KIT/packages/sensors/src/keyboard.ts`, `TUTOR/frontend/lib/keyboardSignals.ts` | Drop | Editor changes already arrive as `code.edit`. Keystroke timing is a behavioural biometric that would need lab-mode gating, and the spec doesn't ask for it. | none |

### 3.3 Event logging: batching, timestamps, clock sync

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Session clock: ms since session start on `performance.now()`, new segment after a reload, wall-clock anchors, detects sleep and clock jumps | `KIT/packages/core/src/clock.ts` | Reuse as-is | Exactly what `clientMono` needs, including reloads. The time source is injectable, so it is tested with fake time (`KIT/packages/core/test/clock.test.ts`). | `apps/web/src/lib/logger/clock.ts` · P1 |
| Clock sync with the server: bursts at start and after resume, then periodic rounds; midpoint and round-trip time per reading | `KIT/packages/core/src/clock-sync.ts` | Adapt | Basis for `clockOffsetMs`. Add the estimate (offset from the fastest round trips) and attach it to every event. | `apps/web/src/lib/logger/clock-sync.ts` · P1 |
| Server time endpoint (`GET /time`, monotonic, `no-store`) | `KIT/apps/receiver/src/app.ts` | Adapt | One route that clock sync needs. | `apps/api/src/routes/time.ts` · P1 |
| IndexedDB store: open with a timeout, fall back to memory, atomic writes, single-writer check | `KIT/packages/core/src/store/{indexeddb,memory,types}.ts` | Adapt | Becomes the offline event queue, keyed by `eventId` instead of stream chunks. The single-writer check handles one session open in two tabs. | `apps/web/src/lib/logger/queue.ts` · P1 |
| Unload spill: write unsent data to `sessionStorage` on page hide, merge it after a reload | `KIT/packages/core/src/session.ts` (`#spill` and the spill helpers near the end of the file) | Adapt | Browsers abort IndexedDB writes started while a page unloads; this closes that gap for "flush on page hide". Extract it from a 1,574-line class into a small module. | `apps/web/src/lib/logger/lifecycle.ts` · P1 |
| Upload retry rules: retry only 408/425/429/5xx and network errors, exponential backoff, request timeout, body size cap, `keepalive` under 64 KiB on page hide, readable errors | `KIT/packages/core/src/http-sink.ts` | Adapt | Proven rules. Replace the parts-and-manifest protocol with event batches (`POST /events` every ~2 s or 50 events). | `apps/web/src/lib/logger/uploader.ts` · P1 |
| Payload guard: refuses binary and image values (ArrayBuffer, Blob, ImageData, VideoFrame, data URLs) | `KIT/packages/core/src/streams.ts` (`guardRow`) | Adapt | A client-side second line of defence for "no raw video", next to Zod validation on the server. | `apps/web/src/lib/logger/guard.ts` · P1 |
| Parts-and-manifest upload protocol and its file-based receiver | `KIT/spec/upload-protocol.md`, `KIT/apps/receiver/src/{store,parse,rows,recover}.ts` | Drop | Designed for whole-session files on disk. Events in MongoDB, deduplicated on `eventId`, make retries safe more simply. | none |
| Tutor's signal batcher | `TUTOR/frontend/hooks/useSignalBatcher.ts` | Drop | Drops a window on any network error. No queue, retry, dedupe or clock sync. | none |
| UUID helper | `KIT/packages/core/src/util/id.ts` | Drop | The spec needs UUIDv7 (time-ordered); this makes v4. Lesson kept: `crypto.randomUUID` only exists on https. | UUIDv7 via the `uuid` package in `packages/shared` · P1 |
| SHA-256 in the browser | `KIT/packages/core/src/util/sha256.ts` | Drop | The server hashes the consent text with `node:crypto`. | none |

### 3.4 Consent, sessions, participants, assignment

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Consent record: text version plus SHA-256 of the exact text shown, a decision per signal, unknown ids rejected, withdrawal field | `KIT/packages/core/src/consent.ts`, types in `KIT/packages/core/src/manifest.ts` | Adapt | Matches the spec's versioned consent record; the hash proves which text a participant saw. Hash on the server from the stored text. | `packages/shared/src/consent.ts` (schema), `apps/api/src/services/consent.ts` · P1 |
| Disclosure per signal ("we record", "we never record"), English and Finnish | `KIT/packages/core/src/consent.ts` (`describeSensors`), `KIT/packages/core/src/sensor.ts` (`SensorDisclosure`) | Adapt | One source for the consent screen and the student's "what's being recorded" panel. | `packages/shared/src/disclosure.ts` · P1 |
| Consent form: nothing pre-ticked, statements confirmed one by one, required vs optional signals, "save a copy" | `KIT/packages/react/src/consent.tsx` | Adapt | Accessible base. Restyle; show the webcam option only in lab mode. | `apps/web/src/components/consent/ConsentForm.tsx` · P1 |
| Sequential participant codes (P001…) from an atomic counter | `TUTOR/backend/src/pilotRoutes.ts`, `Counter` in `TUTOR/backend/src/models.ts` | Adapt | Short codes are easier for researchers than UUIDs. One counter per study. | `apps/api/src/services/participants.ts` · P1 |
| Stages that only move forward, via atomic conditional updates; a retried request is a no-op | `TUTOR/backend/src/studyRoutes.ts` (`/stage`, `/finish`) | Adapt | Right pattern for session state and the session schedule (1..N); safe under retries. | `apps/api/src/services/sessions.ts` · P1, P2 |
| Permuted-block randomisation, stored per block, race-safe upsert | `TUTOR/backend/src/allocation.ts` | Adapt | Sound design, but hard-coded to 2 groups × 2 test orders. Generalise to N conditions and a configurable block size; unit-test the balance. | `apps/api/src/services/assignment.ts` · P2 |
| Test runs kept apart: own counter and blocks, `isTest` flag | `TUTOR/backend/src/{studyRoutes,models}.ts` | Adapt | Researchers' trial runs must never use real allocation slots or enter analyses. | `apps/api/src/services/assignment.ts`, participant schema · P2 |
| Withdrawal: stop, delete, keep a tombstone; refuse later uploads with 410 | `KIT/packages/core/src/session.ts` (withdraw), `KIT/apps/receiver/src/store.ts` (`.withdrawn` marker) | Adapt | Same meaning as the spec's withdraw flow. The 410 rule stops events still in flight from re-creating deleted data. | `apps/api/src/services/withdrawal.ts` · P2 |
| Pilot intake form (age, gender, field, confidence, …) | `TUTOR/frontend/components/collect/IntakeForm.tsx`, `TUTOR/backend/src/pilotRoutes.ts` | Drop | Background questions belong in researcher-defined questionnaires, not a fixed form. | none |
| Pilot block order (balanced Latin square) | `TUTOR/backend/src/pilotRoutes.ts` (`BLOCK_ORDERS`) | Drop | Counterbalancing task order isn't in the spec. | none |
| In-memory fallback when MongoDB is down | `TUTOR/backend/src/{db,store}.ts` | Drop | Research data must fail loudly, not vanish. Docker Compose always provides MongoDB. | none |

### 3.5 Check-ins

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Check-in scheduler: counts task time only, jitter, waits for a pause in typing, maximum wait, limit | `KIT/packages/react/src/probe.ts` (`ProbeScheduler`) | Adapt | Pure and tested (`KIT/packages/react/test/probe.test.ts`). Add a minimum gap shared by timer and event triggers, and the event triggers (3 failed runs in 2 min, 90 s idle after an error). | `apps/web/src/lib/checkins/scheduler.ts` · P1 |
| Item model (scale and choice items) and recorded fields (`trigger`, `reason`, `outcome`, `rt`) | `KIT/packages/react/src/probe.ts`, `KIT/spec/README.md` ("probe" markers) | Adapt | Covers the emotion choice and the valence/arousal sliders; `trigger` and `reason` record why a check-in appeared. | `packages/shared/src/checkins.ts` · P1 |
| Tutor's check-in pop-up: 700 ms before answers count, focus moved off the input, saved in the background | `TUTOR/frontend/components/SelfReportProbe.tsx` | Adapt | Stops a click or keystroke aimed at the editor from becoming an answer. Rebuild as a small non-modal card. | `apps/web/src/components/checkin/CheckinCard.tsx` · P1 |
| Default options (engaged, confused, bored, frustrated, none of these) | `TUTOR/frontend/components/SelfReportProbe.tsx` (`CHECKIN_OPTIONS`) | Adapt | Close to the spec's defaults; add "curious", call "none of these" "neutral". | `packages/shared/src/checkins.ts` · P1 |
| Kit's check-in dialog | `KIT/packages/react/src/probes.tsx` | Drop | A modal `<dialog>`; the spec wants a non-blocking card. | none |

### 3.6 Support: trigger → LLM → client

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Trigger timing rules: consecutive readings, nothing early in a task, cooldown, maximum per task, expiry | `TUTOR/frontend/lib/nudges.ts` (`NUDGE_RULES`, `nudgeToOffer`, `helpFor`) | Adapt | Proven rules. Move them to the server and generalise into per-condition rule config. Pure functions, easy to test. | `apps/api/src/services/support/rules.ts` · P2 |
| Support message with a "why" line and an expiry bar | `TUTOR/frontend/components/NudgeBubble.tsx` | Adapt | Already shows its reason. Add "helpful / not helpful" and dismiss. | `apps/web/src/components/support/SupportCard.tsx` · P2 |
| Gemini call: timeout per attempt, one retry on transient errors only, a fallback text that doesn't reveal the condition, `fallback` flag stored | `TUTOR/backend/src/gemini.ts` (`askGemini`) | Adapt | Becomes `GeminiProvider` behind `LlmProvider`. The neutral fallback keeps conditions comparable when the API fails. | `apps/api/src/services/llm/{provider,gemini}.ts` · P4 |
| Hint, chat and nudge prompts | `TUTOR/backend/src/gemini.ts` (`buildPrompt`, `buildChatPrompt`, `buildNudgePrompt`) | Drop | Written for probability maths, and they send the inferred state. Rewrite for programming with minimum task context (open question 5 in §6). | none |
| Tutor chat panel | `TUTOR/frontend/components/TutorChat.tsx` | Drop | Tunnelma has no tutor chat; Phase 3 chat is between students. | none |

### 3.7 ML service (Phase 4)

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Inference API: FastAPI `/infer` and `/health`, input shape and finiteness checked, model info in every response | `TUTOR/ml-service/main.py` | Adapt | The contract carries over. Remove the A/B PDF endpoint. | `services/ml/app/main.py` · P4 |
| Run folders: weights always loaded with their scaler; startup fails on mismatched features, states or layer shapes | `TUTOR/ml-service/predictor.py` | Adapt | Prevents silently wrong predictions. Generalise beyond the fixed 13 features. | `services/ml/app/predictor.py` · P4 |
| LSTM architecture | `TUTOR/ml-service/model.py` | Adapt | Small and generic; make feature count and states parameters. The non-biometric model may not need an LSTM; decide in the Phase 4 plan. | `services/ml/app/model.py` · P4 |
| Preprocessing: log1p on heavy-tailed columns, standardisation saved with the model | `TUTOR/ml-service/preprocess.py` | Adapt | Same pattern; the feature list comes from `packages/shared`, replacing three hand-synced copies (frontend, backend, Python). | `services/ml/app/preprocess.py` · P4 |
| Training: labels from check-ins, only windows that ended before the prompt, 5-fold CV split by participant, baselines, early stopping, seeded runs | `TUTOR/ml-service/train.py` | Adapt | The evaluation method is the valuable part and is what the model card needs. Point data loading at Tunnelma's events. | `services/ml/training/train.py` · P4 |
| Training report page | `TUTOR/ml-service/{visualize.py,report_template.html}` | Adapt | Evidence for the model card: folds, curves, confusion matrix. | `services/ml/training/report.py` · P4 |
| ML client in the API (5 s timeout, falls back to "unknown") and recent-window buffer | `TUTOR/backend/src/{ml,store}.ts` | Adapt | Support keeps working if the ML service is down. | `apps/api/src/services/ml-client.ts` · P4 |
| Trained weights | `TUTOR/ml-service/runs/` | Drop | Different task (probability maths) and features; derived from real participants under another study's consent; macro-F1 0.41 ± 0.12 vs 0.39 for logistic regression on 21 people. | none |
| MongoDB address read from the backend's `.env` | `TUTOR/ml-service/mongo.py` | Drop | Each service reads only its own environment. | none |

### 3.8 Questionnaires (Phase 2)

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Scoring and validation: raw NASA-TLX (0–100 in steps of 5, mean), TAM construct means | `TUTOR/backend/src/questionnaires.ts` | Adapt | Correct rules; drive them from the template definition instead of hard-coded keys. | `apps/api/src/services/questionnaires/scoring.ts` · P2 |
| Item wording: NASA-TLX (official wording), TAM items PU/PEOU/BI/AD with sources | `TUTOR/frontend/lib/studyQuestionnaires.ts` | Adapt | Ship as editable templates. Rewrite TAM items for programming (they mention maths); researchers paste their own instrument version. | `packages/shared/src/questionnaires/templates.ts` · P2 |
| SUS | same files | Drop | Not requested. Easy to add later as a template. | none |
| Pre/post knowledge tests | `TUTOR/frontend/lib/studyTests.ts`, `TUTOR/frontend/components/study/StudyTest.tsx` | Drop | Maths content; not in the spec. | none |

### 3.9 Researcher views

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Zoomable timeline: lanes, zoom, scroll, drag to zoom, a lane per group member, shaded gaps | `KIT/apps/demo/components/timeline.tsx`, `KIT/apps/demo/lib/draw.ts` | Adapt | Closest match to the spec's timeline view. Load events from the API instead of zip files. | `apps/web/src/components/timeline/` · P1 |
| Gap finder: pauses, reloads, hidden tab, per-signal gaps | `KIT/apps/demo/lib/check.ts` | Adapt | Basis for gaps in the data-quality view; simple shading in P1. | `apps/api/src/services/quality.ts` · P2 |
| Stream statistics: counts, exact interval percentiles | `KIT/packages/core/src/export/stats.ts` | Adapt | Expected vs received event rates for the data-quality view. | `apps/api/src/services/quality.ts` · P2 |
| Group members on one timeline | `KIT/apps/demo/lib/group.ts` | Adapt | One lane per member. | `apps/web/src/components/timeline/` · P3 |
| Clock drift fit between devices | `KIT/python/mmstudykit/src/mmstudykit/_group.py` | Adapt (only if needed) | All clients sync with one server, so per-event `clockOffsetMs` should be enough. Port only if group timelines show drift. | export service · P3 |
| Tutor's state chart | `TUTOR/frontend/components/results/StateTimeline.tsx` | Drop | One participant's inferred states; superseded by the kit's timeline. | none |

### 3.10 Export and data formats

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| CSV/JSONL encoding: RFC 4180, empty field = missing, fixed precision per column, no `-0`, every key present in JSONL | `KIT/packages/core/src/export/encode.ts` | Reuse as-is | Rules that pandas and R read reliably; tested (`KIT/packages/core/test/encode.test.ts`). | `apps/api/src/services/export/encode.ts` · P1 |
| Zip with fixed 1980 entry times (`fflate`) | `KIT/packages/core/src/export/zip.ts` | Adapt | Real entry times would reveal the exporter's timezone; fixed ones make output reproducible. | `apps/api/src/services/export/zip.ts` · P1 |
| Columns described with type, unit and description | `KIT/packages/core/src/streams.ts` (`ColumnSpec`) | Adapt | Same idea for the data dictionary, but generated from Zod descriptions so it can't drift. | `packages/shared/scripts/data-dictionary.ts` · P1 |
| Session-bundle format, manifest JSON Schema, fixtures | `KIT/spec/`, `KIT/packages/core/src/{manifest.ts,export/bundle.ts}` | Drop | One zip per session with stream files. Tunnelma exports per study: CSV per event type, JSON Lines, participant/session/condition tables, data dictionary. | none |
| Python bundle reader | `KIT/python/mmstudykit/` | Drop | Reads the kit's format; Tunnelma exports plain CSV and JSON Lines. | none |
| Download routes | `TUTOR/backend/src/downloadRoutes.ts` | Drop | Serves participant data without authentication. | none |
| Group comparison statistics: Mann–Whitney U, Hedges' g, ANCOVA, no p-values below a minimum n | `TUTOR/ml-service/ab_report.py` | Adapt | For the condition comparison in the sample notebook. Remove the PDF printing via Chrome. | `docs/guide/analysis.ipynb` · P5 |
| Colab notebook structure: badge, example data download, timeline plot | `KIT/notebooks/analyse-a-recording.ipynb` | Adapt | Template for the sample notebook. | `docs/guide/analysis.ipynb` · P5 |

### 3.11 Seed and synthetic data

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Synthetic participants: seeded random generator, normal/Poisson/binomial draws, a hidden state that drives behaviour and noisy self-reports, `synthetic: true`, `--reset` | `TUTOR/backend/scripts/seed-mock-pilot.ts` | Adapt | Same approach for the Phase 1 demo sessions, with new content (coding events, Python tasks). The flag keeps synthetic data out of real analyses. | `apps/api/scripts/seed/` · P1 |
| Example recordings | `KIT/examples/data/` | Drop | Made by a script, not people, but in the kit's format. | none |

### 3.12 Tooling and repository

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Strict TypeScript base config (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, …) | `KIT/tsconfig.base.json` | Adapt | Matches "strict TypeScript everywhere". Changed to `Bundler` resolution with type-checking only (`noEmit`), see ADR 0001. | `tsconfig.base.json` · Step 0.2 |
| ESLint flat config: `strictTypeChecked`, type-only imports, explicit return types on exports, React hooks rules, Prettier | `KIT/eslint.config.js` | Adapt | New paths and ignores, including `reference/**`. | `eslint.config.js` · Step 0.2 |
| Prettier, EditorConfig, `.gitattributes`, `.nvmrc` (Node 24) | `KIT/.prettierrc.json`, `KIT/.editorconfig`, `KIT/.gitattributes`, `KIT/.nvmrc` | Adapt | Same conventions. Markdown is no longer re-wrapped, so wide tables stay compact; the video-fixture rules in `.gitattributes` are dropped. | repo root · Step 0.2 |
| pnpm workspace with a version catalog and explicit build-script decisions | `KIT/pnpm-workspace.yaml` | Adapt | One place for versions. Re-check every version against the registry when scaffolding. | `pnpm-workspace.yaml` · Step 0.2 |
| CI: frozen lockfile, format, lint, typecheck, build, tests, telemetry off, Playwright browsers | `KIT/.github/workflows/ci.yml` | Adapt | Same shape; add a pytest job when `services/ml` exists. | `.github/workflows/ci.yml` · Step 0.2 |
| Same-origin `/api` proxy through Next.js rewrites | `TUTOR/frontend/next.config.ts` | Adapt | No CORS, and browser extensions can't interfere. WebSockets (Yjs, P3) will need their own route. | `apps/web/next.config.ts` · Step 0.2 |
| Port choice and clean exit on `EADDRINUSE` | `TUTOR/backend/src/index.ts`, `TUTOR/README.md` | Adapt | macOS AirPlay uses port 5000; the API should use another. | `apps/api/src/index.ts` · Step 0.2 |
| Consistent JSON error handler; origin allowlist; constant-time token comparison | `KIT/apps/receiver/src/app.ts` | Adapt | Starting point for the API's error format and security middleware. | `apps/api/src/middleware/` · P1, P5 |
| Strict Content-Security-Policy (only own origin and API) | `KIT/apps/demo/scripts/csp.mjs` | Adapt | Enforces "no third parties". Move from post-processing static HTML to Next.js headers. | `apps/web/next.config.ts` headers · P4 (lab), P5 |
| Licence check: permissive licences only in shipped code, no GPL/AGPL anywhere | `KIT/scripts/licenses.mjs` | Adapt | Part of dependency scanning. | `scripts/licenses.mjs` · P5 |
| Turborepo | `KIT/turbo.json` | Drop | `pnpm -r` is enough at this size. | none |
| Changesets, release and docs workflows, VitePress site, jsPsych package | `KIT/.changeset/`, `KIT/.github/workflows/{release,docs}.yml`, `KIT/docs/.vitepress/`, `KIT/packages/jspsych/` | Drop | Tunnelma is an app, not published packages; docs are Markdown in `docs/guide/`. | none |
| Generic React study shell (`<Study>`, context, gate, study bar) | `KIT/packages/react/src/{study,context,gate,controls,ui}.tsx` | Drop | Wraps arbitrary studies; Tunnelma has its own flow. Useful pieces are adapted above. | none |

### 3.13 Docs, ethics and open-source files

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Privacy page: what is and isn't recorded, pseudonymous is not anonymous, EU AI Act summary | `KIT/docs/privacy.md` | Adapt | Good base for the ethics pack. Reword the AI Act part: unlike the kit, Tunnelma estimates states in Phase 4, so it must explain course vs lab mode. | `docs/ethics/` · P5 |
| Face docs: how it works, worker measurements | `KIT/docs/{face,face-worker}.md` | Adapt | Reference for lab-mode docs and the model card. | `docs/` · P4 |
| English and Finnish participant wording | `KIT/packages/react/src/{strings,finnish}.ts` | Adapt | A head start on the Finnish UI. | `apps/web/src/i18n/` · P5 |
| CITATION.cff, CONTRIBUTING.md, SECURITY.md, CODE_OF_CONDUCT.md, issue templates | `KIT/` root, `KIT/.github/ISSUE_TEMPLATE/` | Adapt | Open-source hygiene. | repo root · P5 |
| Apache-2.0 licence | `KIT/LICENSE` | Drop | Tunnelma is MIT (decision 1 in §6). | none |

### 3.14 Never copy

| Feature / module | Source path | Decision | Why | Target location |
| --- | --- | --- | --- | --- |
| Real participant data and anything derived from it | `TUTOR/db-backups/`, `TUTOR/exports/`, `TUTOR/ml-service/runs/`, `TUTOR/ml-service/ab-reports/` | Drop | Personal data from your pilot and A/B study: MongoDB dumps with background answers, a feature CSV for P001–P020, trained weights, reports. | none |
| Secrets and local settings | `TUTOR/backend/.env`, `TUTOR/ml-service/.env`, local tool settings (`settings.local.json`) in a dot-folder at the tutor's root | Drop | Not opened during this audit. Tunnelma's `.env.example` files are written from scratch. | none |
| IDE extension hooks | `TUTOR/.github/modernize/`, `KIT/.github/modernize/` | Drop | Telemetry hooks from a VS Code extension, not project code (untracked in both repos). | none |
| MediaPipe binaries and model | `TUTOR/frontend/public/mediapipe/`, `KIT/apps/demo/public/mmstudykit-face/`, `KIT/packages/face/.test-assets/` | Drop | Generated by the asset script with a hash check; git-ignored. | none |
| Build and test output | `KIT/apps/demo/out/`, `KIT/.roundtrip/`, `**/.vitest/`, `**/.turbo/`, `KIT/.cache/`, `**/*.tsbuildinfo`, Python caches, `node_modules/`, `.venv/` | Drop | Artefacts. | none |
| Maths content and tutor UI | `TUTOR/frontend/lib/{exercises,problems,studyTask,studyTests,contentLevel,problemReport}.ts`, other `TUTOR/frontend/components/**` | Drop | A different domain. Tunnelma ships 6–8 new Python tasks. | none |

## 4. Not in either project (new work)

- Monaco editor, with `code.edit` as diffs plus snapshots every 30 s and on every run (P1)
- `CodeRunner` interface and Pyodide in a Web Worker: time limit, stdout/stderr, test results (P1)
- Zod event schema with typed payloads per event type, UUIDv7 ids, generated data dictionary (P1)
- Event ingestion: dedupe on `eventId`, reject `signal.*` in course mode and without consent (P1; tested in P4)
- Researcher accounts and roles. The spec asks me to check the auth approach with you first; I will propose it in the Phase 1 plan.
- Join by study code; study and condition editor (P1, P2)
- Server-side support engine over the event stream; scripted responses (P2)
- Questionnaire builder (P2)
- Audit log, retention setting, scheduled deletion (P2)
- Yjs with `y-monaco` and a y-websocket server, presence, chat (P3)
- 6–8 introductory Python tasks with hidden tests (P1)
- Integrations: LTI 1.3 or TIM, Lab Streaming Layer, server-side C# runner (P5, explore first)

## 5. Risks and things to watch

1. **Licences.** The kit is Apache-2.0; the tutor has no licence file; Tunnelma is MIT. Git history shows Talha Bin Nayyar is the only author of both, so the code is relicensed by its author (decision 1 in §6). MediaPipe and its model keep their own Apache-2.0 notice, shipped with the generated assets.
2. **MediaPipe sends data to Google.** Tasks 1.x posts usage metrics with no opt-out. The kit pins 1.2.3 and blocks this in the worker; the tutor uses 0.10.35, which has no metrics code but is older. Every version bump needs the network check re-run.
3. **The kit says it will never infer emotions.** Reusing its code is fine, but Tunnelma's docs must not copy that claim. Phase 4 estimation stays non-biometric in course mode and lab-only for webcam features.
4. **`reference/` must stay out of builds.** It holds real participant data and secrets. `.gitignore` already excludes it. Step 0.2 must also exclude it in `.dockerignore` (otherwise `docker build` sends it as build context) and in the ESLint, Prettier, TypeScript and Vitest config.
5. **Head pose isn't fully verified.** The kit notes that the sign convention of its head-pose angles still needs checking against a recorded face clip.
6. **Everything ported from the tutor needs tests.** It has none.

## 6. Decisions

Decided on 2026-12-11:

1. **Licence and authorship.** Code taken from the study kit is relicensed under MIT by its author. Talha Bin Nayyar is the only name in every author list (`package.json`, `LICENSE`, `CITATION.cff`, docs). No AI assistant or tool is mentioned or credited anywhere: not in commit messages or trailers, files, comments or docs.
2. **Two extra non-biometric event types, added in Phase 1:**
   - `page.state`: visibility, focus, page hide/show, freeze/resume, online/offline. Explains gaps in the data.
   - `clock.sync`: the raw clock readings (offset and round trip). Lets the offset be re-estimated later, which matters for group timelines.

Open until the Phase 4 plan (recommendation in brackets):

3. **Signal granularity.** Send `signal.face` and `signal.mouse` as windowed summaries rather than per frame. [5-second windows, like the tutor.]
4. **Default face features in lab mode.** [Eye openness, iris position, head pose, face presence and quality on by default. Blendshapes off unless the researcher enables them: they are facial-expression scores, the closest thing to emotion recognition from biometric data.]
5. **What the LLM receives.** The tutor's prompts told Gemini that webcam and mouse signals classified the student as, for example, "confused". The spec says minimum task context only. [Task text, the student's current code, the latest error or test output, and the trigger type. No signal values, state estimates or IDs.]
