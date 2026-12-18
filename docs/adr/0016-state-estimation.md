# ADR 0016: State estimation and the ML service

- Status: Accepted
- Date: 2026-12-18

## Context

Phase 4 lets a study estimate once a minute whether a participant is struggling, and lets a support rule act on the estimates (BUILD_SPEC §7). The study kit's tutor had an inference service, training scripts and an LSTM trained on real participants; the reuse plan (§3.7) keeps the service and training, not its weights or data. Two rules from the spec shape the design: course mode must never infer anything from biometric signals ([ethics/biometrics.md](../ethics/biometrics.md)), and a test must fail if a course model receives keystroke-timing or mouse features. Tunnelma has no real data to train on yet.

## Decision

- **A separate Python service** (`services/ml`: Python 3.13, FastAPI, numpy; scikit-learn for training only; managed with uv). It keeps no state and reads no database. The API computes named features from events and sends them over HTTP; the service returns an estimate with the model's id, version and whether it learned from synthetic data. The alternative, the service reading MongoDB itself, would need a second feature implementation in Python and database credentials in a second service.
- **Only the API can reach it.** In Docker it publishes no port and shares an internal network with the API alone. It is optional: without it, estimates are `unknown` and everything else works.
- **Models as JSON**, one folder each: weights, scaler, feature names and labels in `model.json`, a required `MODEL_CARD.md` and the training report. The version is the file's SHA-256. No pickle. A broken model stops the service at startup.
- **Logistic regression, one label:** `struggling` (the next check-in answer is frustrated or confused) or not. Cross-validated in five folds split by participant, against two baselines. The tutor's LSTM scored barely above logistic regression on its own data and needs torch; it can come back if real data shows it helps.
- **Training reads a study export** (`pnpm ml:dataset`, `pnpm ml:train`), so withdrawn participants, whom exports leave out, never reach training data. Features use only events from before the check-in appeared.
- **Course models read task-level features only**, counted in whole minutes. The allowlist is in `packages/shared/src/ml.ts`, copied into the service by a script that CI checks. Five guards: the service will not load a course model with another feature and refuses a request that sends one; training refuses such a column; the feature extractor's output does not change when signal events are added or edits move within their minute; no allowed name looks like a keystroke, mouse or face feature; and the API's client will not ask a lab model for a course study.
- **Lab models** read the course features plus the last minute of webcam and mouse windows (ADR 0017). Without both, the API stores an `unknown` estimate without calling the service.
- **Estimates are logged, not shown.** A study chooses a model or none (the default), fixed once it opens. The support poll makes at most one `state.estimate` a session minute, with the features sent; the client waits 2 s at most. Researchers see estimates on the timeline; students never do. They lead to a hint only through the `estimated_state` rule (two estimates in a row at 0.7 or more by default), which is off by default and limited to solo conditions.
- **Shipped models are synthetic:** `course-v1` and `lab-v1`, trained on studies the seed script makes up. Their training tables ship with them, and a test rebuilds each model from its table.

## Consequences

- Development, CI and Docker need Python and uv for the service; Tunnelma still runs without it.
- The shipped models show that estimation works from end to end and say nothing about students. They are labelled synthetic in the service, on the Setup tab, in every estimate and in their cards. Before a study relies on estimates, it should retrain on a pilot's real check-ins and give the model a new id, so earlier estimates stay traceable to their weights.
- Whole minutes make estimates slow to follow a change, by a minute or more. If the data protection officer's answer on coarse pauses is stricter, one constant changes and the models are retrained.
- Group sessions get estimates per member, from the group's work and the member's own check-ins, but the rule does not act on them in this phase.
