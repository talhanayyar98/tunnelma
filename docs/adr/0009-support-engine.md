# ADR 0009: The support engine and how hints reach the browser

- Status: Accepted
- Date: 2026-12-11

## Context

Conditions differ in the support participants get: none, scripted hints, and in Phase 4 hints from a language model. To compare conditions, the moments when a participant would have been helped must be known in every condition, not only where help was given. Hints must not be readable ahead of time, the condition must not show in the network traffic, and in `course` mode the decision may use task-level events only ([biometrics note](../ethics/biometrics.md)). The reuse plan (§3.6) put the decision on the server.

## Decision

- **Rules on the server.** Each condition has up to three rules over the session's events: `failed_runs` (N failed runs within S seconds), `idle_after_error` (no editing for S seconds after a failed run) and `checkin_answer` (a check-in answered with chosen items). They read only the task on screen, runs and their test results, whether code was edited, and check-in answers.
- **Limits, the same in every condition:** nothing in the first seconds of a task, a cooldown between hints, and a maximum per task. Each piece of evidence is used once.
- **Every trigger is logged** as a `support.trigger` event, in every condition, with its reason and outcome: `delivered`, `logged_only` (no support), `too_early`, `cooldown`, `task_limit` or `no_hint_left`. Trigger counts can then be compared across conditions.
- **The browser polls** `POST /sessions/:id/support` every 5 s while the task view is visible, in every condition, after sending its queued events. The rules run on the stored events; new triggers are stored, and the hints given are returned until the browser logs them as `hint.shown`. A participant in "No support" makes the same requests as one with hints.
- **Hints stay on the server** until they are given: the task's own hints in order, then the condition's general hints.
- **Server-made events.** `support.trigger` (and `questionnaire.response`) are made by the API and marked `source: server`. A trigger's id comes from the session, the rule and the moment, so two polls that decide the same trigger store it once.
- **One rules module.** `rules.ts` is pure; the API and the seed's simulated sessions use the same code.

## Consequences

- A hint can come up to about 5 s after its trigger.
- 100 participants polling every 5 s make 20 small requests a second, which one server handles. Phase 3's WebSocket can carry hints instead of the poll.
- Time-based rules (`idle_after_error`) fire only while the page polls, that is while it is visible and online.
- The participant's own `hint.shown`, `hint.rated` and `hint.closed` events say what they saw and did; the server's `support.trigger` says what was decided and why. Analyses can tell a hint given from a hint seen.
- Phase 4 adds the `llm` support type behind the same triggers and limits.
