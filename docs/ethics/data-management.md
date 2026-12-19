# Inputs for a data management plan

What to write about Tunnelma in a data management plan (for example in DMPTuuli, or a funder's template), section by section. Copy what applies and add your study's own decisions in [brackets]. The column-by-column description of every file is the [data dictionary](../DATA_DICTIONARY.md); what is recorded in each mode is in [modes.md](modes.md).

> This describes how Tunnelma is built. It helps you write the plan; it does not replace your university's data management support, the data protection officer or the ethics review.

## 1. Data collection

**What data.** Participants work on programming tasks in their browser. Tunnelma records, under pseudonymous ids:

- **events** with a time stamp: sessions and tasks opened, code edits (grouped by second), runs with their output, errors and test results, check-in answers, hints shown and rated, tab visibility and network state; in group work, who typed which edits, chat messages and collaboration prompts; with generated hints, each request to the language model and its reply; with state estimation, each estimate; in lab studies with consent, webcam and mouse features every 5 seconds;
- **tables:** participants (code, condition, consent and withdrawal times), sessions (start, end, browser name and main version, operating system, language setting, window size, time zone), groups, hints, consents (the exact text version agreed to), questionnaire answers and scores;
- **settings:** the study's mode, consent texts, check-in, support and model settings, and the exact version of every task used.

Names, email addresses, student numbers, IP addresses, video, audio, screen recordings and the timing of individual keystrokes are never recorded.

**How.** The browser queues events and sends them in batches; the server checks each against the schema, drops duplicates and stores it. Each event carries the participant's device time, a session clock that ignores changes to the device's clock, the estimated offset to the server's clock, and a sequence number, so gaps and lost events show. The study's data quality page flags sessions with missing or delayed data.

**Formats.** All open and documented, readable without Tunnelma:

| File | Format |
| --- | --- |
| `events.jsonl` | JSON Lines: every event, one per line |
| `events_<type>.csv`, `participants.csv`, `sessions.csv` and the other tables | CSV (RFC 4180, UTF-8) |
| `tasks/<id>@<version>.yaml` | YAML, the task file format |
| `study.json` | JSON |
| `prompts/<version>.md`, `DATA_DICTIONARY.md` | Markdown |

**Volume.** [Number] participants × [number] sessions. In the [scale test](../scale-test.md), a study export took about 3 KiB per participant-minute compressed (a zip file), and the database about 7.5 KB: for example, 100 participants × 10 sessions × 60 minutes gives an export of about 180 MB and a database of about 450 MB.

## 2. Documentation and metadata

- Every export contains `DATA_DICTIONARY.md`: every file and column, its type, unit and meaning. It is generated from the same schemas the server checks data against, so it cannot drift from the data.
- Every event carries the version of the event schema it follows. The schema is versioned semantically: new event types and optional fields raise the minor version; anything that could break an analysis raises the major version.
- `README.txt` in the export says when and by whom it was made; `study.json` holds the study's settings; `task_versions.csv` and `tasks/` hold the exact tasks participants saw; `consents.csv` holds the consent text versions.
- Demo and test data are marked (`synthetic`, `isTest`) so they can be left out.

## 3. Storage and backup during the study

- **Where:** a MongoDB database on [the server, its location and who maintains it]. Tunnelma is self-hosted, so the data stays on that server. [For personal data, CSC recommends ePouta over cPouta.]
- **In the participant's browser,** only until it reaches the server: events wait in the browser's storage while offline and are sent when the connection is back. When a session is finished, the browser forgets the participant.
- **Backups:** nightly, compressed and encrypted with a public key, kept 14 days on the server. The private key is kept off the server, by [whom, where]. [Backups are also copied to [where], because one server is a single point of failure.] Restoring is tested in CI on every change.
- **Exports** that researchers download for analysis are their responsibility: keep them on [encrypted university storage], not on personal devices or in personal cloud accounts.

## 4. Access and security

| Role       | May                                                                        |
| ---------- | -------------------------------------------------------------------------- |
| Viewer     | Read studies and sessions                                                  |
| Researcher | Also change studies, make participant codes, withdraw participants, export |
| Admin      | Also manage accounts and read the whole activity log                       |

- Every researcher has a personal account. Every view of a session, every export and every change is logged with who and when; the log is never deleted.
- All traffic is HTTPS; the database and the ML service are on internal networks that the internet cannot reach; database passwords and keys are files readable only by the server's administrators, never in images or logs.
- The server's logs hold no participant data, cookies or addresses.
- The [threat model](../security/threat-model.md) lists the risks and protections in full.

## 5. Legal and ethical requirements

- The data is **pseudonymous personal data** under the GDPR: participants are not named, but they could be recognised from what they write. [Legal basis, as in the privacy notice.]
- Participants agree to a consent text whose exact version is stored; in lab studies they agree to each signal separately.
- **What participants type is stored as typed.** Code comments and chat messages may contain names or other personal details; participants are asked to leave them out, and the consent screen says chat is stored as written.
- The data includes participants' own reports of how they feel, and in some studies estimates of it. [Whether your ethics review treats this as sensitive.]
- [Generated hints: the task, the participant's code and the last error are sent to [provider]; see [generated-hints.md](generated-hints.md).]
- [Lab studies: webcam and mouse features; see [biometrics.md](biometrics.md).]
- Privacy notice: [link]; ethics review: [committee, decision number and date].

## 6. Retention and deletion

- **During the study,** a participant who withdraws is left out of exports at once, and their data is deleted from the database within 10 minutes. A record that the code joined and withdrew remains, so the numbers stay right.
- **After the study,** Tunnelma deletes all participant data of a closed study the number of days after closing set on its Setup tab: [number] days for this study. Researchers are warned 14 days before; reopening the study cancels the deletion.
- **Backups** keep deleted data for up to 14 more days. A restore applies again the withdrawals made since the backup, as long as the database it replaces still holds them; if that database was lost, the research team applies them again by hand, so keep a record of withdrawal requests outside Tunnelma.
- **Kept after deletion:** the study's settings, tasks and consent texts; the activity log, which names participant codes and the researchers' accounts; daily counts of requests to the language model, which hold no participant data.
- **Exports** already downloaded are not touched by Tunnelma's deletion: [how and when you delete them].

## 7. Sharing and archiving

The export is pseudonymous, not anonymous. Before sharing it outside the research team or archiving it as open data:

- replace the participant, session and group ids with new random ones, and drop the codes;
- read code, code comments and chat messages for names, email addresses and other personal details;
- consider whether exact times, browser details and time zones together could single someone out in a small study;
- in lab studies, consider whether webcam features (head pose, eye and iris measures) could identify someone, and leave out facial-expression scores unless they are needed;
- check that the consent text allowed this kind of sharing.

[Where you will archive the data (for example the Finnish Social Science Data Archive), in which form, under which licence, and for how long.]

## 8. Responsibilities

- Data management during the study: [name]
- The server and its backups: [name or unit]
- The backup key: [name]
- Archiving and deletion after the study: [name]
