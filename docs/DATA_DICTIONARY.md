# Data dictionary

<!-- Generated from the Zod schemas in packages/shared by `pnpm dictionary`. Do not edit by hand. -->

Event schema version: **1.3.0**. Every study export contains a copy of this file.

Each event carries the version it was recorded under (`schemaVersion`), so a study that ran across an upgrade can be read event by event. A new minor version only adds event types or optional fields: analyses written for an earlier one keep working. A new major version removes, renames or changes types or fields, and Tunnelma’s changelog says how to read older data.

## Conventions

- An empty cell means the value is missing or does not apply.
- Times are ISO 8601 in UTC, such as `2026-12-11T10:00:00.000Z`. Durations and offsets are in milliseconds.
- Ids are UUIDv7: they sort by creation time. Participants appear only under pseudonymous ids and codes.
- Cells of type "list" hold JSON; the fields of each element are listed below the table.
- Booleans are written as `true` and `false`.
- Text, including code, is exported exactly as recorded. Spreadsheet programs may treat cells starting with `=` as formulas; import the files instead of opening them directly.
- Rows with `synthetic` = true are demo data made by the seed script. Leave them, and participants with `isTest` = true, out of analyses.

## Files in an export

| File | Contents |
| --- | --- |
| `events.jsonl` | Every event, one JSON object per line, with the payload nested under `payload`. |
| `events_<type>.csv` | One file per event type: the envelope columns, then the payload columns. |
| `participants.csv` | One row per participant. |
| `sessions.csv` | One row per session. |
| `session_summary.csv` | One row per session with counts from its events: the table for comparing conditions. |
| `conditions.csv` | One row per condition of the study. |
| `groups.csv` | One row per group: members of a group condition who worked together. |
| `group_members.csv` | One row per group member, with what they did and their share of the group’s total. Members who withdrew have no row, and the shares count only the others. |
| `hints.csv` | One row per hint given, with what the participant saw and, for generated hints, the last request to the model and its reply. |
| `consents.csv` | One row per consent given, with the exact text version. |
| `task_versions.csv` | One row per task version the study used: those its sessions got and those its schedule fixed. |
| `schedule.csv` | One row per task of each scheduled session, with the task version it uses. |
| `questionnaire_items.csv` | The questionnaire codebook: one row per item of every version. |
| `questionnaire_answers.csv` | One row per answer (long format); skipped items have no row. |
| `questionnaire_scores.csv` | One row per questionnaire response and subscale: the subscale mean. |
| `tasks/<id>@<version>.yaml` | The exact content of each task version in `task_versions.csv`, in the task file format, without the reference solution. |
| `study.json` | The study settings: mode, the language participants see, consent texts, check-in settings, generated-hint settings and task list. |
| `prompts/<version>.md` | The system prompts of the hint prompt version the study used, with their SHA-256 (studies with generated hints). |
| `DATA_DICTIONARY.md` | This file. |
| `README.txt` | When and by whom the export was made, and the schema version. |

## Event envelope

The first columns of every event file.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `eventId` | id |  | yes | Unique event id (UUIDv7, made in the browser). Duplicates are dropped. |
| `schemaVersion` | text |  | yes | Version of the event schema the event follows, such as 1.0.0. |
| `studyId` | id |  | yes | Study the event belongs to. |
| `sessionId` | id |  | yes | Session the event belongs to. |
| `participantId` | id |  | yes | Pseudonymous id of the participant. |
| `groupId` | id |  | no | Group of the session (see groups.csv); empty for solo sessions and in the waiting room. |
| `clientTs` | datetime |  | yes | Wall-clock time on the participant's device when the event happened (ISO 8601, UTC). |
| `clientMono` | number | ms | yes | Time since the session started, from the browser’s monotonic clock. Not affected by changes to the device clock; continues across page reloads. |
| `pageLoadId` | id |  | no | Id of the page load that made the event. With seq it shows lost events. Empty for events made by the server and before schema 1.1.0. |
| `seq` | integer |  | no | Number of the event within its page load: 1, 2, 3, … A missing number is a lost event. Empty for events made by the server and before schema 1.1.0. |
| `clockOffsetMs` | number | ms | no | Estimated server time minus device time. clientTs plus this gives server-aligned time. Empty before the first clock sync. |
| `serverTs` | datetime |  | yes | When the server received the event (ISO 8601, UTC). |
| `source` | text |  | yes | client: made in the participant's browser. server: made by the API, such as support.trigger, or code.edit in group sessions; its clientTs and clientMono are the server's estimate of the participant's time. Values: `client`, `server`. |
| `synthetic` | boolean |  | yes | True for demo data made by the seed script. |

## Event types

### `session.start`

The participant started a session. File: `events_session_start.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `sessionIndex` | integer |  | yes | Session number for this participant: 1 for the first. |
| `taskIds` | list of text (JSON) |  | yes | Tasks of the session, in order. |

### `session.end`

The participant ended the session. File: `events_session_end.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `reason` | text |  | yes | finished: all tasks passed. left: the participant ended the session before that. Values: `finished`, `left`. |

### `task.open`

A task was opened, or the participant switched tasks. File: `events_task_open.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `taskId` | text |  | yes | Task now on screen. |
| `taskVersion` | text |  | yes | Version of the task: a hash of its content, so any change gives a new version. |
| `position` | integer |  | yes | Position of the task in the session, from 1. |
| `total` | integer |  | yes | Number of tasks in the session. |
| `by` | id |  | no | Group sessions: the member who moved the group to this task; empty for solo sessions. |

### `code.edit`

The code changed. Grouped per second of typing. In group sessions the server makes it, in the session of the member who typed. File: `events_code_edit.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `taskId` | text |  | yes | Task id, such as py-loops. |
| `docVersion` | integer |  | yes | Version of the code after these changes. |
| `changes` | list (JSON) |  | yes | Changes in the order they happened; applying them one by one to the previous code gives the new code. Grouped per second of typing, so individual keystroke timing is not kept. In group sessions each event holds one member’s changes, and applying the group’s events in docVersion order rebuilds the shared code. |

Each element of `changes`:

| Field | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `offset` | integer |  | yes | Character position where the change starts. |
| `deleted` | integer |  | yes | Number of characters removed at that position. |
| `inserted` | text |  | yes | Text inserted at that position. |

### `code.snapshot`

The full code, every 30 s if changed and on every run. In group sessions the server makes the open and interval snapshots, in every member’s session. File: `events_code_snapshot.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `taskId` | text |  | yes | Task id, such as py-loops. |
| `docVersion` | integer |  | yes | Version of the code in the editor; goes up by one with every change. In group sessions, the version of the shared code, counted by the server. |
| `reason` | text |  | yes | open: task opened. interval: every 30 s if the code changed. run: on every run. Values: `open`, `interval`, `run`. |
| `code` | text |  | yes | The full code. |

### `code.run`

The participant ran the code; the run finished. File: `events_code_run.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `taskId` | text |  | yes | Task id, such as py-loops. |
| `runId` | id |  | yes | Id of the run; links code.error and test.result to it. |
| `docVersion` | integer |  | yes | Version of the code that ran. In group sessions, the shared version when the server allowed the run; the code.snapshot of the run has the exact code. |
| `status` | text |  | yes | ok: the code ran. error: it raised an error. timeout: it hit the time limit. Values: `ok`, `error`, `timeout`. |
| `durationMs` | number | ms | yes | How long the run took. |
| `stdout` | text |  | yes | Printed output, cut to 4096 characters. |
| `stdoutTruncated` | boolean |  | yes | True if stdout was cut. |
| `stderr` | text |  | yes | Error output, cut to 4096 characters. |
| `stderrTruncated` | boolean |  | yes | True if stderr was cut. |

### `code.error`

A run ended with a Python error. File: `events_code_error.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `taskId` | text |  | yes | Task id, such as py-loops. |
| `runId` | id |  | yes | Run this belongs to (see code.run). |
| `errorType` | text |  | yes | Python exception name, such as SyntaxError or TypeError. |
| `message` | text |  | yes | Error message. |
| `line` | integer |  | no | Line in the student's code; empty if unknown. |

### `test.result`

The hidden tests ran after a run. File: `events_test_result.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `taskId` | text |  | yes | Task id, such as py-loops. |
| `runId` | id |  | yes | Run this belongs to (see code.run). |
| `passed` | integer |  | yes | Tests passed. |
| `total` | integer |  | yes | Tests run. |
| `tests` | list (JSON) |  | yes | Result of each test. |

Each element of `tests`:

| Field | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `name` | text |  | yes | Test name. |
| `passed` | boolean |  | yes | Whether the test passed. |
| `message` | text |  | no | Why it failed; empty if it passed. |

### `editor.focus`

The editor gained or lost focus. File: `events_editor_focus.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `taskId` | text |  | yes | Task id, such as py-loops. |
| `focused` | boolean |  | yes | True when the editor gained focus, false when it lost it. |

### `editor.idle`

No editing for 30 s, or editing resumed after that. File: `events_editor_idle.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `taskId` | text |  | yes | Task id, such as py-loops. |
| `state` | text |  | yes | start: 30 s passed without an edit. end: editing resumed, or the participant left the task. Values: `start`, `end`. |
| `idleMs` | number | ms | yes | At start: the threshold (30 000). At end: the whole idle time. |

### `checkin.shown`

A check-in card appeared, and why. File: `events_checkin_shown.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `checkinId` | id |  | yes | Id of this check-in; links it to its response. |
| `trigger` | text |  | yes | timer: regular interval. failed_runs: several failed runs in a short time. idle_after_error: no editing for a while after a failed run. Values: `timer`, `failed_runs`, `idle_after_error`. |
| `reason` | text |  | yes | Plain-language reason in the study’s language, such as "3 failed runs in 2 min". |
| `taskId` | text |  | no | Task on screen when the check-in appeared. |

### `checkin.response`

A check-in card was answered, dismissed or expired. File: `events_checkin_response.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `checkinId` | id |  | yes | Check-in this answers (see checkin.shown). |
| `outcome` | text |  | yes | answered: an option was chosen. dismissed: closed without answer. expired: closed itself. Values: `answered`, `dismissed`, `expired`. |
| `itemId` | text |  | no | Chosen answer option; empty unless answered. |
| `valence` | integer |  | no | Valence slider, 1 (unpleasant) to 9 (pleasant); empty if not shown, or not moved or clicked. |
| `arousal` | integer |  | no | Arousal slider, 1 (calm) to 9 (excited); empty if not shown, or not moved or clicked. |
| `rtMs` | number | ms | yes | Time from showing the card to the outcome. |

### `page.state`

The tab was hidden or shown, lost focus, or went offline. File: `events_page_state.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `state` | text |  | yes | visible/hidden: tab shown or hidden. focus/blur: window focused or not. online/offline: network. pagehide/pageshow: leaving or returning to the page. freeze/resume: the browser paused the tab. Values: `visible`, `hidden`, `focus`, `blur`, `online`, `offline`, `pagehide`, `pageshow`, `freeze`, `resume`. |

### `clock.sync`

One round of clock synchronisation with the server. File: `events_clock_sync.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `readings` | list (JSON) |  | yes | Raw readings of this sync round, so the offset can be recalculated later. |
| `estimateMs` | number | ms | yes | Offset estimate after this round (from the fastest round trips); used as clockOffsetMs. |

Each element of `readings`:

| Field | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `offsetMs` | number | ms | yes | Server time minus device time in one reading. |
| `rttMs` | number | ms | yes | Round-trip time of that reading. |

### `support.trigger`

A support rule fired, and what followed. Made by the server, in every condition; in groups, in each member’s session. File: `events_support_trigger.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `triggerId` | id |  | yes | Id of this trigger; links it to the hint it led to. In group sessions, the same in every member’s session. |
| `rule` | text |  | yes | failed_runs: several failed runs in a short time. idle_after_error: no editing for a while after a failed run. checkin_answer: a check-in answered with one of the chosen options. estimated_state: the study’s model estimated, several times in a row, that the participant is struggling. Values: `failed_runs`, `idle_after_error`, `checkin_answer`, `estimated_state`. |
| `reason` | text |  | yes | Plain-language reason in the study’s language, such as "3 failed runs in 2 min". |
| `taskId` | text |  | yes | Task on screen when the rule fired. |
| `outcome` | text |  | yes | delivered: a hint was given. logged_only: the condition gives no support. cooldown: too soon after the last hint. too_early: the task had only just opened. task_limit: the most hints for this task were given. no_hint_left: no scripted hint was left to give. Values: `delivered`, `logged_only`, `cooldown`, `too_early`, `task_limit`, `no_hint_left`. |
| `hintId` | id |  | no | Hint given (see hint.shown); empty unless delivered. |

### `hint.shown`

A hint appeared, with its "Why am I seeing this?" line. File: `events_hint_shown.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `hintId` | id |  | yes | Id of the hint; links it to its rating and closing. |
| `triggerId` | id |  | yes | Trigger that led to it (see support.trigger). |
| `taskId` | text |  | yes | Task id, such as py-loops. |
| `kind` | text |  | yes | task: one of the task's scripted hints. template: a general hint of the condition. llm: written by a language model (see events_llm_call.csv). generic: the fixed neutral hint, when a generated hint failed and no scripted hint was left. Values: `task`, `template`, `llm`, `generic`. |
| `hintIndex` | integer |  | yes | Position of the hint in its list, from 1. For generated and generic hints: the number of the hint on the task. |
| `text` | text |  | yes | Hint text as shown. |
| `why` | text |  | yes | The "Why am I seeing this?" line as shown. |
| `fallback` | text |  | no | Why a generated hint was replaced by this one (llm conditions only); empty otherwise. Values: `timeout`, `rejected`, `error`, `budget`, `paused`, `not_configured`, `interrupted`. |

### `hint.rated`

The participant rated a hint. File: `events_hint_rated.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `hintId` | id |  | yes | Hint rated (see hint.shown). |
| `rating` | text |  | yes | The participant’s rating. Values: `helpful`, `not_helpful`. |

### `hint.closed`

A hint card closed. File: `events_hint_closed.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `hintId` | id |  | yes | Hint closed (see hint.shown). |
| `reason` | text |  | yes | dismissed: the participant closed it. task_changed: they moved to another task. session_end: the session ended. Values: `dismissed`, `task_changed`, `session_end`. |

### `questionnaire.response`

The participant sent a questionnaire. Stored by the server once it has checked the answers, so its clientTs and clientMono are server time. File: `events_questionnaire_response.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `questionnaireId` | id |  | yes | Questionnaire answered. |
| `version` | integer |  | yes | Questionnaire version shown. |
| `when` | text |  | yes | pre: before a session. post: after a session. end: once, after the last session of the study. Values: `pre`, `post`, `end`. |
| `answers` | list (JSON) |  | yes | One element per answered item; skipped items are left out. |
| `durationMs` | number | ms | yes | Time from showing the questionnaire to sending it. |

Each element of `answers`:

| Field | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `itemId` | text |  | yes | Item answered. |
| `value` | number |  | no | Scale answer; empty for other item types. |
| `text` | text |  | no | Free-text answer; empty for other item types. |
| `choices` | list of text (JSON) |  | no | Chosen option ids; empty for other item types. |

### `group.formed`

The member’s group formed and the tasks began. Made by the server. File: `events_group_formed.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `groupCode` | text |  | yes | Short code of the group, numbered per study: G001, G002, … |
| `formation` | text |  | yes | random: groups form from the waiting room, first come, first served, anew for every session. manual: teams of participant codes made by the researchers, the same in every session. Values: `random`, `manual`. |
| `members` | list (JSON) |  | yes | Members, in joining order. |
| `waitedMs` | number | ms | yes | How long this member waited in the waiting room. |

Each element of `members`:

| Field | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `participantId` | id |  | yes | Member. |
| `label` | text |  | yes | Colour name the group saw. Values: `Violet`, `Amber`, `Teal`, `Rose`. |

### `group.presence`

The member’s live connection to the group opened or closed. Made by the server. File: `events_group_presence.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `state` | text |  | yes | online: the member's live connection opened. offline: it closed, or stopped answering for about 30 s. Values: `online`, `offline`. |

### `chat.message`

The member sent a chat message to the group. Stored by the server, so its clientTs and clientMono are server time. File: `events_chat_message.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `messageId` | id |  | yes | Id of the message. |
| `taskId` | text |  | yes | Task on screen when it was sent. |
| `text` | text |  | yes | The message as written. Participants may have typed personal details. |

### `script.trigger`

A collaboration script fired, and what followed. Made by the server, in each member’s session. File: `events_script_trigger.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `triggerId` | id |  | yes | Id of the trigger; the same in every member’s session. |
| `script` | text |  | yes | role_swap: driver and navigator roles that rotate. explain_before_run: a prompt to explain the code before a run. turn_taking: a nudge when one member has done most of the typing. Values: `role_swap`, `explain_before_run`, `turn_taking`. |
| `reason` | text |  | yes | Plain-language reason in the study’s language, as in "Why am I seeing this?". |
| `outcome` | text |  | yes | delivered: the group saw the prompt. logged_only: the condition only logs this script. cooldown: too soon after the last prompt of this script. Values: `delivered`, `logged_only`, `cooldown`. |
| `taskId` | text |  | yes | Task on screen. |
| `driverId` | id |  | no | role_swap: the member who is driver from now on. |
| `runId` | id |  | no | explain_before_run: the run that was asked for (see code.run). |
| `shares` | list (JSON) |  | no | turn_taking: how the typing was shared. |

Each element of `shares`:

| Field | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `participantId` | id |  | yes | Member. |
| `share` | number |  | yes | Share of the characters typed in the window. |

### `script.shown`

A collaboration prompt appeared, with its "Why am I seeing this?" line. File: `events_script_shown.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `triggerId` | id |  | yes | Trigger (see script.trigger). |
| `script` | text |  | yes | role_swap: driver and navigator roles that rotate. explain_before_run: a prompt to explain the code before a run. turn_taking: a nudge when one member has done most of the typing. Values: `role_swap`, `explain_before_run`, `turn_taking`. |
| `text` | text |  | yes | Prompt text as shown. |
| `why` | text |  | yes | The "Why am I seeing this?" line as shown. |

### `script.closed`

A collaboration prompt closed. File: `events_script_closed.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `triggerId` | id |  | yes | Trigger (see script.trigger). |
| `reason` | text |  | yes | acknowledged: the member pressed OK, or "Run now". dismissed: they closed it. replaced: a newer prompt of the same script took its place. task_changed: the group moved to another task. session_end: the session ended. Values: `acknowledged`, `dismissed`, `replaced`, `task_changed`, `session_end`. |
| `waitedMs` | number | ms | no | explain_before_run, for the member who ran: from the prompt to "Run now". |

### `llm.call`

One request to the language model while writing a generated hint. Made by the server; in groups, in each member’s session. File: `events_llm_call.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `callId` | id |  | yes | Id of this request; the same in every group member’s session. |
| `hintId` | id |  | yes | Hint being written (see hint.shown and hints.csv). |
| `triggerId` | id |  | yes | Trigger that asked for the hint (see support.trigger). |
| `attempt` | integer |  | yes | 1 for the first request for this hint, 2 for a retry. |
| `provider` | text |  | yes | gemini: Google’s Gemini API. openai_compatible: a local or hosted model with an OpenAI-style chat API. fake: canned replies, for tests only. Values: `gemini`, `openai_compatible`, `fake`. |
| `model` | text |  | yes | Model the study asked for. |
| `modelVersion` | text |  | no | Model version the provider reported using; empty if it did not say. |
| `promptVersion` | text |  | yes | Version of the system prompt, kept in the repository. Values: `hint-v1`. |
| `promptSha256` | text |  | yes | SHA-256 of the exact system prompt used (the export has its text). |
| `temperature` | number |  | yes | Sampling temperature. |
| `prompt` | text |  | yes | The request as sent, after the system prompt: task, code, latest error or failed tests, reason and earlier hints. Never ids, check-in answers, signals or the reference solution. |
| `reply` | text |  | no | The reply as received; empty if none came. |
| `check` | text |  | no | Result of the output check on the reply; empty if no reply came. Values: `passed`, `empty`, `too_long`, `too_many_sentences`, `code_block`, `inline_code`, `code_lines`, `solution_overlap`. |
| `latencyMs` | number | ms | yes | From sending the request to the reply or the failure. |
| `inputTokens` | integer | tokens | no | Tokens in the request, as the provider counted them. |
| `outputTokens` | integer | tokens | no | Tokens in the reply, as the provider counted them. |
| `error` | text |  | no | Why the request failed, such as a timeout or an HTTP status; empty if it did not. |

### `state.estimate`

An estimate of the participant’s state by the study’s model. Made by the server; never shown to the participant. File: `events_state_estimate.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `estimateId` | id |  | yes | Id of this estimate. |
| `taskId` | text |  | yes | Task on screen. |
| `model.id` | text |  | yes | Model id; it starts with the mode the model is for (course- or lab-). |
| `model.version` | text |  | no | Version of the model file, as the ML service reports it; empty when the service was not asked or did not answer. |
| `model.synthetic` | boolean |  | no | True if the model was trained on synthetic data: it says nothing about real students. Empty when the service was not asked or did not answer. |
| `state` | text |  | yes | struggling: the model expects a frustrated or confused check-in answer. not_struggling: any other. unknown: no estimate, because the ML service did not answer or refused the request, or a lab model had no webcam or no mouse window in the last minute (see the error). Values: `struggling`, `not_struggling`, `unknown`. |
| `probability` | number |  | no | Estimated probability that the participant is struggling; empty if unknown. |
| `features` | object |  | yes | The feature values sent to the model, or that would have been sent, by name (JSON); see services/ml. |
| `latencyMs` | number | ms | yes | Time the ML service took to answer. |
| `error` | text |  | no | Why there is no estimate: the service not answering or refusing the request, or no_signals when a lab model had no webcam or no mouse window in the last minute. Empty otherwise. |

### `signal.face`

Webcam features of one 5-second window, computed in the browser (lab mode, with consent). No images. File: `events_signal_face.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `windowStartMono` | number | ms | yes | Start of the window, in session time (as clientMono). |
| `windowMs` | number | ms | yes | Length of the window. |
| `frames` | integer |  | yes | Camera frames analysed in the window. |
| `faceShare` | number |  | yes | Share of the analysed frames in which a face was found. |
| `eyeOpenness` | number |  | no | Mean eye openness: lid distance over eye width, both eyes (about 0.25–0.35 open, near 0 closed). Empty without a face. |
| `blinks` | integer |  | yes | Blinks: eyes closing after being open. |
| `irisH` | number |  | no | Mean horizontal iris position along the eye, in eye widths, from the subject's right (0) to their left (1), averaged over both eyes; about 0.5 looking straight ahead. Empty without a face. |
| `irisV` | number |  | no | Mean vertical iris position, in eye widths from the corner-to-corner line, positive towards the lower lid. Empty without a face. |
| `gazeSpread` | number |  | no | Spread of the iris positions: standard deviation across frames, horizontal plus vertical. Empty without a face. |
| `headYaw` | number | degrees | no | Mean head rotation about the vertical axis. |
| `headPitch` | number | degrees | no | Mean head rotation about the horizontal axis. |
| `headRoll` | number | degrees | no | Mean head tilt. |
| `headMovement` | number | degrees/s | no | Head movement: summed change of yaw and pitch between frames, per second. |
| `brightness` | number |  | no | Mean brightness of the camera image, 0 (black) to 1 (white). |
| `fps` | number | frames/s | yes | Frames analysed per second. |
| `inferenceMs` | number | ms | no | Median time to analyse one frame. |
| `blendshapes` | object |  | no | Mean facial-expression scores by MediaPipe name (JSON). Only in studies that turned them on; empty otherwise. |

### `signal.mouse`

Mouse features of one 5-second window (lab mode, with consent). File: `events_signal_mouse.csv`.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `windowStartMono` | number | ms | yes | Start of the window, in session time (as clientMono). |
| `windowMs` | number | ms | yes | Length of the window. |
| `travelPx` | number | px | yes | Distance the pointer moved. |
| `speed` | number | px/s | yes | Mean pointer speed while moving. |
| `clicks` | integer |  | yes | Clicks (pointer presses). |
| `idleShare` | number |  | yes | Share of the window in which the pointer did not move. |
| `areas.task` | number |  | yes | Share of the window with the pointer over the task description. |
| `areas.editor` | number |  | yes | Share of the window with the pointer over the code editor. |
| `areas.output` | number |  | yes | Share of the window with the pointer over the output and test results. |

## Tables

### `participants.csv`

One row per participant.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `id` | id |  | yes | Pseudonymous participant id. |
| `studyId` | id |  | yes | Study the participant joined. |
| `code` | text |  | yes | Short pseudonymous code, numbered per study: P001, P002, … for participants, T001, … for test participants. |
| `conditionId` | id |  | no | Condition the participant is assigned to; empty for a code made in advance and not used yet. |
| `assignment.method` | text |  | no | random: each participant gets a condition at random. block: permuted blocks, so the conditions stay balanced. manual: researchers choose the condition when they make participant codes. Values: `random`, `block`, `manual`. |
| `assignment.block` | integer |  | no | Block the participant was drawn from (block method); empty otherwise. |
| `assignment.at` | datetime |  | no | When the participant was assigned. |
| `isTest` | boolean |  | yes | True for researchers trying the study; leave out of analyses. |
| `team` | integer |  | no | Team made by the researchers, who work together (manual group formation); empty otherwise. |
| `createdAt` | datetime |  | yes | When the participant joined, or their code was made. |
| `joinedAt` | datetime |  | no | When the participant gave consent and joined; empty for a code not used yet. |
| `withdrawnAt` | datetime |  | no | When the participant withdrew; empty if not. |
| `dataDeletedAt` | datetime |  | no | When the participant’s sessions and events were deleted; empty if they are kept. |
| `synthetic` | boolean |  | yes | True for demo data made by the seed script. |

### `sessions.csv`

One row per session.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `id` | id |  | yes | Session id. |
| `studyId` | id |  | yes | Study the session belongs to. |
| `participantId` | id |  | yes | Participant of the session. |
| `conditionId` | id |  | yes | Condition the session ran under. |
| `groupId` | id |  | no | Group the session was worked in (see groups.csv); empty for solo sessions and until the group forms. |
| `groupState` | text |  | no | Group conditions only. waiting: in the waiting room. grouped: working in a group. alone: started on their own after the wait limit. Values: `waiting`, `grouped`, `alone`. |
| `index` | integer |  | yes | Scheduled session this is: 1 for the first session of the study’s schedule. |
| `attempt` | integer |  | yes | Attempt at the scheduled session: 2 or more if an earlier attempt timed out. |
| `status` | text |  | yes | active or ended. Values: `active`, `ended`. |
| `startedAt` | datetime |  | yes | When the session started (server time). |
| `endedAt` | datetime |  | no | When the session ended (server time); empty if not ended. |
| `endReason` | text |  | no | finished: all tasks passed. left: ended before that. timeout: closed by the server after inactivity. withdrawn: the participant withdrew. Values: `finished`, `left`, `timeout`, `withdrawn`. |
| `lastSeenAt` | datetime |  | yes | Last time the server received anything from the session. |
| `tasks` | list (JSON) |  | yes | Tasks of the session and the exact version of each. |
| `client.browser` | text |  | yes | Browser name and major version, such as Chrome 142. |
| `client.os` | text |  | yes | Operating system, such as macOS or Windows. |
| `client.viewportWidth` | integer | px | yes | Window width. |
| `client.viewportHeight` | integer | px | yes | Window height. |
| `client.timezoneOffsetMin` | integer | min | yes | Minutes to add to local time to get UTC, as JavaScript reports it. |
| `client.language` | text |  | yes | Browser language, such as fi-FI. |
| `rejectedEvents` | integer |  | yes | Events of the session the server refused. |
| `synthetic` | boolean |  | yes | True for demo data made by the seed script. |

Each element of `tasks`:

| Field | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `id` | text |  | yes | Task id, such as py-loops. |
| `version` | text |  | yes | Version of the task: a hash of its content, so any change gives a new version. |

### `session_summary.csv`

One row per session with counts from its events: the table for comparing conditions.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `sessionId` | id |  | yes | Session (see sessions.csv). |
| `participantId` | id |  | yes | Participant (see participants.csv). |
| `participantCode` | text |  | yes | Short pseudonymous code, numbered per study: P001, P002, … for participants, T001, … for test participants. |
| `isTest` | boolean |  | yes | True for test participants, who are left out of analyses. |
| `conditionId` | id |  | yes | Condition (see conditions.csv). |
| `condition` | text |  | yes | Name of the condition. |
| `groupId` | id |  | no | Group the session was worked in (see groups.csv); empty if none. |
| `groupCode` | text |  | no | Short code of the group, numbered per study: G001, G002, … |
| `startedAlone` | boolean |  | yes | True if a group condition’s participant worked alone after the wait limit. |
| `session` | integer |  | yes | Scheduled session number. |
| `attempt` | integer |  | yes | Attempt at that scheduled session. |
| `status` | text |  | yes | active or ended. Values: `active`, `ended`. |
| `endReason` | text |  | no | finished: all tasks passed. left: ended before that. timeout: closed by the server after inactivity. withdrawn: the participant withdrew. Values: `finished`, `left`, `timeout`, `withdrawn`. |
| `startedAt` | datetime |  | yes | When the session started (server time). |
| `endedAt` | datetime |  | no | When it ended (server time); empty if not ended. |
| `durationMs` | number | ms | no | From start to end, server time; empty if not ended. |
| `tasks` | integer |  | yes | Tasks in the session. |
| `tasksSolved` | integer |  | yes | Tasks whose tests all passed at least once; in a group, by a run of any member. |
| `runs` | integer |  | yes | Code runs; in a group, those this participant started. |
| `failedRuns` | integer |  | yes | Runs that ended in an error or a time limit, or whose tests did not all pass (as the support rules count them). |
| `checkinsShown` | integer |  | yes | Check-ins shown. |
| `checkinsAnswered` | integer |  | yes | Check-ins answered. |
| `triggers` | integer |  | yes | Support triggers, in every condition (see events_support_trigger.csv). |
| `hintsDelivered` | integer |  | yes | Triggers that gave a hint. |
| `hintsShown` | integer |  | yes | Hints the participant saw. |
| `hintsHelpful` | integer |  | yes | Hints rated helpful. |
| `hintsNotHelpful` | integer |  | yes | Hints rated not helpful. |
| `chatMessages` | integer |  | yes | Chat messages the participant sent (group work). |
| `promptsShown` | integer |  | yes | Collaboration prompts the participant saw (group work). |

### `conditions.csv`

One row per condition of the study.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `id` | id |  | yes | Condition id. |
| `studyId` | id |  | yes | Study the condition belongs to. |
| `name` | text |  | yes | Condition name. |
| `support.type` | text |  | yes | none: triggers are only logged. scripted: researcher-written hints. llm: hints written by a language model, with scripted hints when it fails. Values: `none`, `scripted`, `llm`. |
| `support.rules` | list of value (JSON) |  | yes | When support is triggered. Triggers are logged in every condition. |
| `support.cooldownSec` | integer |  | yes | Minimum seconds between two hints for the same participant. |
| `support.graceSec` | integer |  | yes | No hint in the first seconds after a task is opened. |
| `support.maxPerTask` | integer |  | yes | Most hints a participant gets per task. |
| `support.templates` | list of text (JSON) |  | yes | General hint texts, given in order once a task has no scripted hints left. |
| `groupSize` | integer |  | yes | 1 for solo work, 2 or more for groups. |
| `collaboration.chat` | boolean |  | yes | Whether members can chat. |
| `collaboration.roleSwap.on` | boolean |  | yes | Whether the group has driver and navigator roles. Without roles nothing is logged. |
| `collaboration.roleSwap.everyMin` | integer | min | yes | Minutes between role swaps. |
| `collaboration.explainBeforeRun.show` | boolean |  | yes | Whether students see the prompt; if not, its triggers are only logged. |
| `collaboration.explainBeforeRun.cooldownSec` | integer | s | yes | Least time between two prompts in a group. |
| `collaboration.turnTaking.show` | boolean |  | yes | Whether students see the prompt; if not, its triggers are only logged. |
| `collaboration.turnTaking.windowSec` | integer | s | yes | Time looked back over. |
| `collaboration.turnTaking.share` | number |  | yes | Share of the typed characters above which one member dominates, such as 0.8. |
| `collaboration.turnTaking.minChars` | integer |  | yes | Least characters the group must have typed in the window. |
| `collaboration.turnTaking.cooldownSec` | integer | s | yes | Least time between two nudges in a group. |
| `createdAt` | datetime |  | yes | When the condition was created. |
| `synthetic` | boolean |  | yes | True for demo data made by the seed script. |

### `groups.csv`

One row per group: members of a group condition who worked together.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `groupId` | id |  | yes | Group id, as in the groupId of events and sessions. |
| `groupCode` | text |  | yes | Short code of the group, numbered per study: G001, G002, … |
| `conditionId` | id |  | yes | Condition of every member (see conditions.csv). |
| `condition` | text |  | yes | Name of the condition. |
| `session` | integer |  | yes | Scheduled session the group worked on. |
| `formation` | text |  | yes | random: groups form from the waiting room, first come, first served, anew for every session. manual: teams of participant codes made by the researchers, the same in every session. Values: `random`, `manual`. |
| `team` | integer |  | no | Team the members came from (manual formation); empty for random formation. |
| `size` | integer |  | yes | Members, including any who withdrew (they have no row in group_members.csv). |
| `formedAt` | datetime |  | yes | When the group formed (server time). |
| `endedAt` | datetime |  | no | When the last member’s session ended; empty while any is active. |
| `durationMs` | number | ms | no | From forming to ending, server time; empty while active. |
| `tasksSolved` | integer |  | yes | Tasks a run of the group solved. |
| `synthetic` | boolean |  | yes | True for demo data made by the seed script. |

### `group_members.csv`

One row per group member, with what they did and their share of the group’s total. Members who withdrew have no row, and the shares count only the others.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `groupId` | id |  | yes | Group (see groups.csv). |
| `groupCode` | text |  | yes | Short code of the group, numbered per study: G001, G002, … |
| `participantId` | id |  | yes | Member (see participants.csv). |
| `participantCode` | text |  | yes | Short pseudonymous code, numbered per study: P001, P002, … for participants, T001, … for test participants. |
| `sessionId` | id |  | yes | The member’s session (see sessions.csv). |
| `label` | text |  | yes | Colour name the group saw. Values: `Violet`, `Amber`, `Teal`, `Rose`. |
| `joinedAt` | datetime |  | yes | When the member joined the group. |
| `charsTyped` | integer |  | yes | Characters the member typed into the shared code (from code.edit). |
| `charsDeleted` | integer |  | yes | Characters the member deleted from the shared code. |
| `runs` | integer |  | yes | Runs the member started. |
| `failedRuns` | integer |  | yes | Of those, runs that ended in an error or a time limit, or whose tests did not all pass. |
| `chatMessages` | integer |  | yes | Chat messages the member sent. |
| `driverMinutes` | number | min | yes | Time as driver, from each role swap to the next; 0 without roles. |
| `promptsShown` | integer |  | yes | Collaboration prompts the member saw. |
| `shareTyped` | number |  | no | The member’s share of the group’s typed characters, 0 to 1; empty if the group had none. |
| `shareDeleted` | number |  | no | The member’s share of the group’s deleted characters, 0 to 1; empty if the group had none. |
| `shareRuns` | number |  | no | The member’s share of the group’s runs, 0 to 1; empty if the group had none. |
| `shareFailedRuns` | number |  | no | The member’s share of the group’s failed runs, 0 to 1; empty if the group had none. |
| `shareChatMessages` | number |  | no | The member’s share of the group’s chat messages, 0 to 1; empty if the group had none. |
| `shareDriver` | number |  | no | The member’s share of the group’s time with a driver, 0 to 1; empty if the group had none. |

### `hints.csv`

One row per hint given, with what the participant saw and, for generated hints, the last request to the model and its reply.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `hintId` | id |  | yes | The hint (see events_hint_shown.csv). |
| `triggerId` | id |  | yes | Trigger that gave it (see events_support_trigger.csv). |
| `sessionId` | id |  | yes | Session (see sessions.csv). |
| `participantId` | id |  | yes | Participant (see participants.csv). |
| `participantCode` | text |  | yes | Short pseudonymous code, numbered per study: P001, P002, … for participants, T001, … for test participants. |
| `conditionId` | id |  | yes | Condition (see conditions.csv). |
| `condition` | text |  | yes | Name of the condition. |
| `groupId` | id |  | no | Group (see groups.csv); empty for solo work. |
| `groupCode` | text |  | no | Short code of the group, numbered per study: G001, G002, … |
| `rule` | text |  | yes | failed_runs: several failed runs in a short time. idle_after_error: no editing for a while after a failed run. checkin_answer: a check-in answered with one of the chosen options. estimated_state: the study’s model estimated, several times in a row, that the participant is struggling. Values: `failed_runs`, `idle_after_error`, `checkin_answer`, `estimated_state`. |
| `reason` | text |  | yes | Why the rule fired, as logged with the trigger. |
| `taskId` | text |  | yes | Task id, such as py-loops. |
| `triggeredMs` | number | ms | no | Session time of the trigger (clientMono). |
| `shownMs` | number | ms | no | Session time the hint appeared; empty if it never did. |
| `kind` | text |  | no | task: one of the task's scripted hints. template: a general hint of the condition. llm: written by a language model (see events_llm_call.csv). generic: the fixed neutral hint, when a generated hint failed and no scripted hint was left. Values: `task`, `template`, `llm`, `generic`. |
| `hintIndex` | integer |  | no | As in events_hint_shown.csv. |
| `text` | text |  | no | Hint text as shown; empty if it never appeared. |
| `why` | text |  | no | The "Why am I seeing this?" line as shown. |
| `fallback` | text |  | no | Why a generated hint was replaced by a scripted one. timeout: no reply in time. rejected: the replies failed the output check. error: the provider failed. budget: the study’s token budget was used up. paused: researchers paused generated hints. not_configured: the provider is not set up on the server. interrupted: the server restarted while the hint was being written. Values: `timeout`, `rejected`, `error`, `budget`, `paused`, `not_configured`, `interrupted`. |
| `provider` | text |  | no | gemini: Google’s Gemini API. openai_compatible: a local or hosted model with an OpenAI-style chat API. fake: canned replies, for tests only. Values: `gemini`, `openai_compatible`, `fake`. |
| `model` | text |  | no | Generated hints: the model asked. |
| `modelVersion` | text |  | no | Generated hints: the model version the provider reported. |
| `promptVersion` | text |  | no | Version of the system prompt, kept in the repository. Values: `hint-v1`. |
| `attempts` | integer |  | yes | Requests made to the model for this hint (see events_llm_call.csv); 0 when none was made. |
| `prompt` | text |  | no | The last request to the model, exactly as sent. |
| `reply` | text |  | no | The model’s last reply, before the output check. |
| `check` | text |  | no | Result of the output check. passed: shown to students. empty: no text. too_long: over 400 characters. too_many_sentences: over 3 sentences. code_block: a fenced code block. inline_code: inline code over one line or 40 characters. code_lines: more than one line that looks like Python. solution_overlap: repeats the reference solution. Values: `passed`, `empty`, `too_long`, `too_many_sentences`, `code_block`, `inline_code`, `code_lines`, `solution_overlap`. |
| `latencyMs` | number | ms | no | Time the model took, all attempts together. |
| `inputTokens` | integer |  | no | Tokens sent, all attempts together. |
| `outputTokens` | integer |  | no | Tokens received, all attempts together. |
| `rating` | text |  | no | The participant’s rating. Values: `helpful`, `not_helpful`. |
| `closed` | text |  | no | dismissed: the participant closed it. task_changed: they moved to another task. session_end: the session ended. Values: `dismissed`, `task_changed`, `session_end`. |

### `consents.csv`

One row per consent given, with the exact text version.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `id` | id |  | yes | Consent record id. |
| `studyId` | id |  | yes | Study the consent is for. |
| `participantId` | id |  | yes | Participant who gave it. |
| `version` | integer |  | yes | Consent text version the participant saw. |
| `sha256` | text |  | yes | SHA-256 of the consent text the participant saw. |
| `choices.mouse` | boolean |  | no | Agreed to mouse features; empty if not offered. |
| `choices.face` | boolean |  | no | Agreed to webcam features; empty if not offered. |
| `givenAt` | datetime |  | yes | When consent was given. |
| `withdrawnAt` | datetime |  | no | When consent was withdrawn; empty if not. |

### `task_versions.csv`

One row per task version the study used: those its sessions got and those its schedule fixed.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `id` | text |  | yes | Task id, such as py-loops. |
| `version` | text |  | yes | Version of the task: a hash of its content, so any change gives a new version. |
| `revision` | integer |  | yes | Revision of the task, counting from 1: the same version as a number people can read. |
| `title` | text |  | yes | Task title. |
| `language` | text |  | yes | Programming language of the task. Values: `python`. |
| `difficulty` | text |  | yes | Rough difficulty. Values: `easy`, `medium`, `hard`. |
| `tags` | list of text (JSON) |  | yes | Topics, such as loops or strings. |
| `hints` | integer |  | yes | Number of scripted hints in this version. |
| `createdAt` | datetime |  | yes | When this version was saved. |

### `schedule.csv`

One row per task of each scheduled session, with the task version it uses.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `session` | integer |  | yes | Scheduled session number. |
| `title` | text |  | yes | Title of the scheduled session. |
| `taskSetId` | id |  | no | Task set the session takes its tasks from. |
| `opensAt` | datetime |  | no | Earliest time it opens; empty if no date is set. |
| `minGapHours` | number | h | no | Least time after the previous session; empty if none. |
| `position` | integer |  | no | Position of the task in the session; empty if the study has not opened yet. |
| `taskId` | text |  | no | Task id, such as py-loops. |
| `taskVersion` | text |  | no | Version of the task: a hash of its content, so any change gives a new version. |

### `questionnaire_items.csv`

The questionnaire codebook: one row per item of every version.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `questionnaireId` | id |  | yes | Questionnaire. |
| `title` | text |  | yes | Title of the questionnaire. |
| `when` | text |  | yes | pre: before a session. post: after a session. end: once, after the last session of the study. Values: `pre`, `post`, `end`. |
| `sessions` | list of integer (JSON) |  | no | Scheduled sessions it is asked in; empty for every session. |
| `version` | integer |  | yes | Questionnaire version, counting from 1. |
| `publishedAt` | datetime |  | yes | When this version was saved. |
| `position` | integer |  | yes | Position of the item in the questionnaire. |
| `itemId` | text |  | yes | Item id, as in questionnaire_answers.csv. |
| `type` | text |  | yes | likert: a scale. choice: single or multiple choice. text: free text. Values: `likert`, `choice`, `text`. |
| `text` | text |  | yes | Question or statement as shown. |
| `required` | boolean |  | yes | Whether an answer was required. |
| `min` | number |  | no | Scale items: lowest point. |
| `max` | number |  | no | Scale items: highest point. |
| `step` | number |  | no | Scale items: step between points. |
| `minLabel` | text |  | no | Scale items: label at the low end. |
| `maxLabel` | text |  | no | Scale items: label at the high end. |
| `subscale` | text |  | no | Scale items: subscale it is scored in. |
| `reverse` | boolean |  | no | Scale items: reverse-scored as min + max − answer. |
| `multiple` | boolean |  | no | Choice items: more than one option allowed. |
| `options` | list (JSON) |  | no | Choice items: the options, as id and label. |
| `maxLength` | integer |  | no | Free-text items: longest answer. |

Each element of `options`:

| Field | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `id` | text |  | yes | Option id, as in the choices column of the answers. |
| `label` | text |  | yes | Option as shown. |

### `questionnaire_answers.csv`

One row per answer (long format); skipped items have no row.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `responseId` | id |  | yes | The questionnaire.response event. |
| `questionnaireId` | id |  | yes | Questionnaire (see questionnaire_items.csv). |
| `version` | integer |  | yes | Version answered (see questionnaire_items.csv). |
| `when` | text |  | yes | pre: before a session. post: after a session. end: once, after the last session of the study. Values: `pre`, `post`, `end`. |
| `participantId` | id |  | yes | Participant (see participants.csv). |
| `sessionId` | id |  | yes | Session it was asked around. |
| `session` | integer |  | yes | Scheduled session number. |
| `answeredAt` | datetime |  | yes | When the server stored the answers. |
| `itemId` | text |  | yes | Item answered (see questionnaire_items.csv). |
| `value` | number |  | no | Scale answer, as given (not reverse-scored). |
| `text` | text |  | no | Free-text answer. |
| `choices` | list of text (JSON) |  | no | Chosen option ids. |

### `questionnaire_scores.csv`

One row per questionnaire response and subscale: the subscale mean.

| Column | Type | Unit | Required | Description |
| --- | --- | --- | --- | --- |
| `responseId` | id |  | yes | The questionnaire.response event. |
| `questionnaireId` | id |  | yes | Questionnaire (see questionnaire_items.csv). |
| `version` | integer |  | yes | Version answered (see questionnaire_items.csv). |
| `when` | text |  | yes | pre: before a session. post: after a session. end: once, after the last session of the study. Values: `pre`, `post`, `end`. |
| `participantId` | id |  | yes | Participant (see participants.csv). |
| `sessionId` | id |  | yes | Session it was asked around. |
| `session` | integer |  | yes | Scheduled session number. |
| `answeredAt` | datetime |  | yes | When the server stored the answers. |
| `subscale` | text |  | yes | Subscale, as set on its items. |
| `mean` | number |  | no | Mean of the answered items, reverse-scored where marked. Raw NASA-TLX is the mean of its six scales. Empty if none was answered. |
| `answered` | integer |  | yes | Items of the subscale answered. |
| `items` | integer |  | yes | Items in the subscale. |

