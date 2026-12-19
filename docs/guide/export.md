# The export

**Download export (zip)**, at the top of every study page, gives the study's whole dataset as one zip file. Admins and researchers can export; viewers cannot. Each export is written to the Activity log, and a researcher can make at most 10 exports in 10 minutes.

The export is made on the fly from the database, so it always has the latest data, and exporting again is safe. It takes about 3 KiB per participant-minute: a 30-minute class of 100 students gives about 8 MB, ready in a few seconds.

**An export is personal data**, though pseudonymous: store it where your data management plan says, such as the university's secure storage, and not on a personal laptop or in email.

## What is in it

| File | Contents |
| --- | --- |
| `README.txt` | When and by whom the export was made, the event schema version, and counts |
| `DATA_DICTIONARY.md` | Every file and column, with types, units and allowed values: the reference for this page |
| `study.json` | The study's settings: mode, language, consent texts, check-ins, generated hints, tasks |
| `participants.csv`, `sessions.csv`, `conditions.csv`, `groups.csv`, `group_members.csv`, `consents.csv` | One row per participant, session, condition, group, group member and consent |
| `session_summary.csv` | One row per session with counts (tasks solved, runs, failed runs, check-ins, hints, chat): **the table for comparing conditions** |
| `hints.csv` | One row per hint: what the participant saw, why, how they rated it, and for generated hints the request and reply |
| `questionnaire_items.csv`, `questionnaire_answers.csv`, `questionnaire_scores.csv` | The codebook, every answer, and the subscale means |
| `schedule.csv`, `task_versions.csv`, `tasks/<id>@<version>.yaml` | The exact task versions each session used (without reference solutions) |
| `prompts/<version>.md` | The system prompts behind generated hints, with their hashes |
| `events.jsonl` | Every event, one JSON object per line |
| `events_<type>.csv` | The same events, one file per type, with the payload as columns |

The [data dictionary](../DATA_DICTIONARY.md) is the same file as in the export, for the current schema version.

## What is left out

- **Withdrawn participants:** their row in `participants.csv` stays, marked withdrawn, but none of their sessions or events.
- **Anything that identifies a person:** there are no names, emails, addresses or personal codes in Tunnelma to export. Participants appear as pseudonymous ids (UUIDs) and short codes (`P012`).
- **Video and images:** lab studies store only the numbers computed in the browser.
- **Reference solutions** of tasks.

## Reading it

- **Leave out** rows with `isTest` = true (researchers trying the study) and `synthetic` = true (demo data).
- **Times:** `serverTs` is when the server received an event, which is reliable for ordering across participants. `clientTs` is the participant's clock; `clientTs + clockOffsetMs` puts it on the server's clock. `clientMono` is the time since the session started, unaffected by clock changes, for durations within a session.
- **Linking events:** a run's `runId` links `code.run`, `code.error`, `test.result` and `code.snapshot`; `checkinId` links a check-in to its answer; `triggerId` and `hintId` link a support trigger to its hint, rating and closing.
- **Lost events:** each page load numbers its events (`pageLoadId`, `seq`); a missing number is a lost event. The Data quality tab counts them per session.
- **Group work:** `code.edit` events in group sessions are made by the server from the shared document and say who typed; `group_members.csv` has each member's share of the typing, runs and chat.
- **Spreadsheets:** import the CSV files rather than opening them directly, since cells that start with `=` would be read as formulas. Lists are JSON inside a cell.

The [sample notebook](analysis.md) shows how to load the files with pandas.

## Schema versions

Every event carries its `schemaVersion`. New event types and new optional fields raise the minor version (1.3 → 1.4); old exports stay readable with the new dictionary. A breaking change would raise the major version, and the changelog would say what changed. `README.txt` names the version the export was made with.
