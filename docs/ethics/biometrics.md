# Biometric signals and what Tunnelma infers from them

> **Status: to be confirmed with the university's data protection officer.** This note records how Tunnelma is built. It is not legal advice and does not replace an ethics review or a data protection impact assessment.

## Why this matters

The EU AI Act prohibits AI systems that infer emotions from biometric data in education institutions, apart from medical or safety uses. The European Commission's guidelines on the Act treat emotion inference from keystrokes or body movements as biometric-based too. Research before a system is placed on the market is treated differently, but Tunnelma makes the safe choice the default, so it can be used in real courses.

## The rule

1. **Biometric signals** in Tunnelma are:
   - webcam features (face landmarks and what is computed from them);
   - mouse movement;
   - typing rhythm: the timing between keystrokes, typing speed and their patterns.
2. **`course` mode** is for real courses:
   - the browser does not load the webcam or mouse modules at all;
   - the API rejects every `signal.*` event;
   - support rules and any state estimation use **task-level events only**: runs, errors, test results, coarse pauses (such as "no editing for 90 s after a failed run") and check-ins the participant answers themselves. They never use typing speed or rhythm, or mouse movement.
3. **`lab` mode** is for lab studies. Webcam and mouse signals are collected only when the study enables them **and** the participant consents to each one. A lab-mode model may use them, and typing rhythm.
4. **No raw video ever leaves the browser.** Only computed features are sent.
5. **Logging edits for research is allowed** in both modes. It is a consent and data protection matter, not an inference. The restriction is on feeding keystroke or mouse dynamics into emotion inference.

## How the code keeps to it

| Part | What it reads | Mode |
| --- | --- | --- |
| Check-in triggers (browser) | Timer, failed runs, idle time after a failed run | Both |
| Support rules (API, `apps/api/src/services/support/rules.ts`) | Which task is on screen, runs and their test results, whether code was edited (not when each key was pressed), check-in answers. In a group, the same over every member's events. | Both |
| Collaboration scripts (API, `apps/api/src/services/scripts/rules.ts`) | Role swap: minutes with a member connected. Explain before run: a member pressing Run. Turn-taking: how many characters each member typed in the last few minutes, as shares of the group's total. Never when each key was pressed, typing speed or the mouse. | Both |
| Data quality (`packages/shared/src/quality.ts`) | Page visibility, network state, clock offsets, event numbering, upload delays. It describes the recording, not the participant. | Both |
| Generated hints (API, `apps/api/src/services/llm/`) | The task, the student's code, the latest error or failed tests, a neutral reason and the earlier hints on the task. Never ids, check-in answers, estimates, signals or chat. See [generated-hints.md](generated-hints.md). | Both |
| Webcam and mouse features (browser, `apps/web/src/lib/signals/`) | Camera frames and pointer events, summarised in the browser every 5 s. Only the numbers are sent; frames never leave the worker's memory. Loaded only when the study enables the signal and the participant agreed to it ([ADR 0017](../adr/0017-webcam-and-mouse-features.md)). | `lab` only |
| State estimation, course models (API and `services/ml`) | The task-level features in the allowlist (`packages/shared/src/ml.ts`), counted in whole minutes: runs, errors, test results, minutes with an edit, minutes with the tab hidden, hints and check-in answers. Five tests fail if a keystroke-timing, mouse or face feature could reach a course model ([ADR 0016](../adr/0016-state-estimation.md)). | Both |
| State estimation, lab models | The course features plus the last minute of webcam and mouse windows. No typing timing: Tunnelma does not capture it (Phase 4 plan, decision 10). | `lab` only |

Estimates are logged for researchers and never shown to students. They lead to a hint only through the `estimated_state` support rule, which is off by default and limited to solo conditions, and the hint says that an estimate prompted it. The shipped models, `course-v1` and `lab-v1`, are trained on synthetic data and labelled as such; they show that the pipeline works, not that it estimates real students well.

`code.edit` events group the edits of each second of typing. They are kept for research (to replay the code), and the support rules read only whether editing happened, to measure coarse pauses.

In group sessions the server records `code.edit` from the shared document, still one event per member and second. The turn-taking script reads only an amount: each member's share of the characters typed since its last trigger, over a window of minutes. That is who did most of the typing, not how they typed, so the collaboration scripts are allowed in `course` mode. Chat messages are stored as written for research; no rule reads them.

## Questions for the data protection officer

1. Do per-second groups of edits, stored for replay and not used for inference, count as biometric data under the AI Act or the GDPR?
2. Is "no editing for N seconds after a failed run" a coarse pause, and not typing rhythm, if N is at least 60 seconds? Tunnelma's default is 90 seconds.
3. Does a lab study at the university count as research before market release, and what does the ethics review need to see for lab-mode webcam and mouse capture?
4. Which retention period should studies default to? Tunnelma deletes a closed study's participant data after the period the researcher sets, and a withdrawn participant's data within 10 minutes.
5. Is each member's share of the characters typed over several minutes (the turn-taking script) an amount of work and not keystroke dynamics?
6. When a group member withdraws, their own events are deleted, but the code the group wrote together stays in the other members' data, as it is also their work. Is that acceptable when students in group studies are told so on the consent screen and before they withdraw?
7. Is a state estimate made from task-level events acceptable in a real course when it only times hints, and does any AI Act obligation apply to it, for example the high-risk uses in education? Until this is answered, estimation is off by default and the shipped models are labelled synthetic.
8. May the task text and a student's code be sent to an LLM provider outside the university (Google, for Gemini) when the consent text says so, a paid key is used and nothing identifying is sent? See [generated-hints.md](generated-hints.md).
