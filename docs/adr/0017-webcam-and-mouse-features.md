# ADR 0017: Webcam and mouse features in lab studies

- Status: Accepted
- Date: 2026-12-18

## Context

Lab studies may record webcam and mouse signals where the study enables them and the participant consents (principle 2). No raw video may ever leave the browser, only computed features (principle 3), and course mode must not load the code at all ([ethics/biometrics.md](../ethics/biometrics.md)). The study kit has a tested face pipeline (MediaPipe Face Landmarker in a worker, an egress guard, quality metrics) and mouse capture; the reuse plan (§3.1, §3.2) ports both. MediaPipe sends usage metrics to Google with no opt-out, and by default it loads its model and wasm from Google's servers.

## Decision

- **Load only when needed.** The session start response says which signals the session records: the study's choice and the participant's consent, all off in course mode. The signal code is a separate chunk loaded by a dynamic import only then. A participant who declines never downloads it, and the API refuses `signal.*` events in course mode and without consent.
- **MediaPipe in a worker, self-hosted.** `@mediapipe/tasks-vision` is pinned at 1.2.3, the version the kit's network check passed. `apps/web/scripts/face-assets.mjs` bundles the worker with esbuild and copies MediaPipe's wasm into `public/face/`; it downloads the Face Landmarker model at build time and checks its SHA-256. None of these files are committed.
- **The egress guard** in the worker allows `fetch` only for the model and wasm, and turns off XMLHttpRequest, WebSocket and EventSource, so MediaPipe's metrics never leave. The worker reports what it refused, and the page logs it with the signal code's marker.
- **A Content Security Policy** on every study page (`connect-src 'self'`, wasm allowed, `frame-ancestors 'none'`) and a stricter one on `/face/`. Even code that got past the guard could talk only to Tunnelma. It covers course studies too, which never load the face code.
- **Frames stay in memory.** The page sends camera frames to the worker as transferred ImageBitmaps, one at a time, at most 15 a second on the CPU. The worker returns numbers only. Nothing is drawn to a canvas the page keeps, stored or sent.
- **5-second windows** (the plan's decision 9). Each signal is summarised into one `signal.face` or `signal.mouse` event every 5 s, through the session's event queue, plus a last partial window of at least 1 s.
  - Webcam: share of frames with a face, eye openness, blinks, gaze position and spread, head pose and movement, brightness, frames and inference time. Facial-expression scores (blendshapes) only if the researcher turns them on. Never images, landmarks or video.
  - Mouse: travel, mean speed, clicks, idle share, and time over the task text, the editor and the output (from `data-signal-area` attributes).
- **A camera check** after consent shows the participant their own preview and whether a face is found. If the camera fails or they choose to go on without it, the session continues without webcam features, and data quality flags the missing coverage.
- **A privacy test** (`e2e/lab-signals.spec.ts`) runs a lab session with Chromium's fake camera. It fails if any request goes to another origin, or any request body or browser storage holds image data. It also checks that a participant who declines never gets the signal code.
- **The lab model reads both signals.** `lab-v1` takes the course features plus the last minute of windows (ADR 0016). Without a webcam and a mouse window in that minute, the estimate is `unknown` without asking the model.

## Consequences

- `pnpm build` and the Docker build need the network once to fetch the model, checked by hash; `pnpm dev` only warns if it cannot.
- A new MediaPipe version must pass the network check before the pin moves: the metrics call is blocked by the guard, not switched off.
- Chromium's fake camera shows no face, so the end-to-end test checks the pipeline, not the face features. The head-pose signs are not yet checked against real faces (reuse plan risk 5).
- The face engine needs WebGL, OffscreenCanvas and Workers; browsers without them continue without webcam features.
- Webcam features depend on light, glasses, camera angle and skin tone. Studies should report coverage and the share of frames with a face, which data quality shows per session.
