# Phase 3 plan: collaboration

Goal (BUILD_SPEC §7): two browsers can solve a task together, every action is attributed to the right participant, and collaboration scripts fire and are logged. One Playwright test covers that flow.

Phase 2 is merged into `main` (PRs #4 and #5). This plan changes the data model (§2), which needs your approval, and leaves five questions open (§8), each with a recommendation.

## 1. What gets built

### How a group session works

1. A condition with a group size of 2–4 makes its participants work in groups. Solo conditions work as before, so one study can compare solo work with pairs.
2. A participant in a group condition who starts a session enters a waiting room. The server forms a group as soon as enough members of the same condition and scheduled session are waiting (question 1).
3. **Every member keeps their own session**, as in Phase 2; the sessions share a `groupId`. Progress pages, questionnaires, check-ins, withdrawal and data quality keep working per participant, and every event still belongs to exactly one participant.
4. The group works on one task at a time in a shared editor, with each other's cursors, a chat, each other's runs and the collaboration prompts.
5. Each member finishes on their own: Finish ends that member's session, and the others are told and can carry on. The group ends when every member's session has ended.

### Student side

1. **Waiting room:**
   - Shows how many members are there and how long the participant has waited.
   - After the study's wait limit (default 5 minutes), "Start on my own" appears next to "Keep waiting". A session started alone has no group and is marked `alone` in the data.
   - Leaving the waiting room ends the session as `left`, as in solo work. Check-ins start only once the tasks do.
2. **Members** are shown by a colour name (Violet, Amber, Teal, Rose), never by code or name: "You", "Amber". The header shows who is online and, when roles are on, who is the driver.
3. **Shared editor:**
   - One shared document per task, with each member's cursor and selection in their colour.
   - Undo only undoes your own changes.
   - The task on screen is shared: when a member opens another task, the whole group moves, with a short notice ("Amber opened task 2").
   - The server puts in the starter code when the group forms, so it can never appear twice.
4. **Runs:** any member can run. The code runs in their browser; the output and test results appear for everyone, marked "Run by Amber". A run that passes every test solves the task for the whole group.
5. **Chat** (a condition setting, on by default; co-located pairs may not need it): a panel next to the task brief, messages of up to 500 characters with the sender's colour name. A reload shows the group's messages again.
6. **Collaboration prompts** look like the hint card, with "Why am I seeing this?", and appear for the whole group.
7. **Check-ins stay personal:** each member gets and answers their own cards. Their failed-run trigger counts the group's runs, since a failed run of shared code happens to everyone.
8. **"What's being recorded"** adds chat messages, who typed which part of the shared code, and who ran it. Cursors are shown to the group but not recorded.

### Collaboration scripts (per condition, run by the server)

| Script | Fires | The group sees |
| --- | --- | --- |
| `role_swap` | When the group forms (roles assigned), then every N minutes (default 5) while a member is connected. | "Swap roles: Amber types (driver), you guide (navigator)." The header shows the roles. In groups of 3–4 there is one driver and the role rotates in order. |
| `explain_before_run` | A member presses Run, at most once per cooldown (default 3 min). | Before the run: "Before you run it, tell each other what you expect to happen." The run starts when the member presses "Run now" (question 5). |
| `turn_taking` | Over the last 5 minutes one member typed more than 80% of the group's characters, and the group typed at least 200. Cooldown 5 min. | "One of you has done most of the typing for a while. How about switching who types?" |

- Every script trigger is logged as `script.trigger` with its reason and outcome: `delivered`, `logged_only` (the script is set to "log only" in this condition) or `cooldown`.
- `explain_before_run` and `turn_taking` are checked in every group condition, so conditions can be compared, as with support triggers. `role_swap` runs only where it is on: without roles there is nothing to swap.
- Researchers set each script's numbers, and whether students see it, per condition. Like the other condition settings, they are fixed once the study opens.
- Scripts use runs and the **amount** each member typed, never typing timing or mouse movement, so they are allowed in course mode. This goes into `docs/ethics/biometrics.md`.

### Support in groups

- In a group, the Phase 2 support rules look at the whole group's events (a failed run by any member counts), and the limits (cooldown, grace period, hints per task) apply to the group.
- A delivered hint goes to every member. Each member's session logs the trigger, with the same `triggerId`, and their own `hint.shown`, rating and closing.
- The support poll stays as it is (HTTP every 5 s, in every condition), so the network traffic still does not reveal the condition.

### Researcher side

1. **Conditions tab:** group size (1 = solo, or 2–4). For groups: chat on or off, and the three scripts with their settings and "show to students" or "log only".
2. **Setup tab:** how groups form, random or manual (question 1), and the wait limit.
3. **Participants tab:** with manual formation, codes are made in teams ("10 teams of 2 for condition Pairs"). The printable slips, the CSV and the list show each participant's team.
4. **Groups tab** (new): one row per group (G001, G002, … per study) with its scheduled session, condition, members, formation time, status, duration and tasks solved.
5. **Group page** (`/researcher/studies/<study>/groups/G001`):
   - **Group timeline:** a set of lanes per member (edits, runs, check-ins, hints, chat) and a shared lane (task changes, scripts, members connecting and leaving), on one time axis: server-aligned time from the moment the group formed.
   - The chat transcript.
   - A member summary: each member's share of typed characters, runs, failed runs, messages and minutes as driver.
   - Viewing a group is audited, like viewing a session.
6. A member's session page links to its group and gains a Group lane (chat, scripts, presence).
7. **Active now** (Data quality tab) adds the participants in the waiting room and the active groups.
8. **Data quality** adds, for group sessions, the time without a live connection, and flags sessions started alone.

### Server

1. **Live connection:** one WebSocket per browser in a group session, at `/api/live`, through the web server like every other API call (ADR 0002).
   - The first message carries the participant token and the session id. The server closes the socket if that message is missing, wrong or later than 5 s. The token never appears in a URL.
   - Binary frames carry Yjs (document sync and cursors). Text frames carry JSON messages checked with Zod schemas from `packages/shared`: the waiting room, members, chat, run requests and results, task changes and prompts.
   - The browser reconnects with backoff; the shared document catches up when it does.
2. **Rooms:** the API keeps one room per active group in memory, with the Yjs document, the connected members and the script timers. The document is saved to MongoDB (`groupDocs`) every few seconds and when the room empties, so a restarted API continues where it left off.
3. **Recording edits** (question 2): every Yjs change arrives on a logged-in socket, so the server knows who made it. The server turns the changes into `code.edit` events in the order it applied them.
   - Consecutive changes by one member within one second become one event, as in solo work, so keystroke timing is not kept. A change by another member closes the current event first.
   - Each event goes into its author's session, with `source: server`.
   - `docVersion` counts the shared document's versions per task, so applying a group's `code.edit` events in `docVersion` order rebuilds the shared code exactly.
   - The server also writes the snapshots of the shared code (when a task opens, and every 30 s if it changed) into every member's session. The snapshot of each run still comes from the browser that ran it.
4. **Group formation:** the waiting room lives in memory, keyed by study, condition, scheduled session and, with manual formation, team. A group is formed only from members connected at that moment; it is written to `groups`, and each member's session gets its `groupId`.

### Export additions

- `groups.csv`: one row per group: code, condition, scheduled session, formation method, team, size, formed and ended.
- `group_members.csv`: one row per group member: group, participant, session, colour name and when they joined. It also has their counts and their share of the group's total: characters typed and deleted, runs, failed runs, chat messages, minutes as driver and prompts shown.
- `session_summary.csv` gains the group, chat messages, prompts shown and whether the session was started alone.
- `participants.csv` gains the team.
- One CSV per new event type.
- Every new table has a Zod schema, so the data dictionary documents it and CI checks it. Withdrawn participants' data is left out, as before.

### Seed

A second demo study, "Demo: pair programming" (join code `TEAM22`, course mode, one session of 3 tasks, random formation):

- conditions "Pairs" (chat on, scripts log only) and "Pairs with scripts" (role swaps every 5 minutes, explain before run, turn-taking);
- 9 synthetic pairs and one participant who started alone after waiting; one pair loses a member halfway;
- members take turns editing and chat with a set of canned lines. Their edits go through the server's edit recorder and the scripts come from the real script rules, so they follow the same rules as live data. Everything is marked synthetic.

The Phase 2 demo study stays as it is.

## 2. Data model changes (need your approval)

| Collection | Change |
| --- | --- |
| `groups` **new** | `_id`, `studyId`, `conditionId`, `code` (G001, numbered per study), `sessionIndex`, `formation` (`random \| manual`), `team` (manual formation), `members[]` (`participantId`, `sessionId`, `label`, `joinedAt`), `position` (the task on screen), `driverId`, `formedAt`, `endedAt`, `synthetic` |
| `groupDocs` **new** | `_id` = group id, the Yjs document state (binary), `updatedAt`. Deleted with the study's data when its retention period ends, or once every member has withdrawn. |
| `studies` | Added `grouping`: `method` (`random \| manual`), `waitMinutes` (empty: no limit). |
| `conditions` | `groupSize` can be edited: 1–4 (the schema's maximum drops from 10 to 4; every existing condition has 1). Added `collaboration`: `chat`, and per script `show` and its settings. |
| `participants` | Added `team` (a number; manual formation only). |
| `sessions` | `groupId` is set when the group forms. Added `groupState`: `waiting`, `grouped` or `alone`; empty in solo conditions. |
| `events` | The new types below. In group sessions the server makes `code.edit` and the open and interval `code.snapshot`. |

Migration `2026-12-004-groups` gives existing studies, conditions and participants the defaults (random formation, no chat or scripts for solo conditions, no team), idempotent like the others.

### Event schema 1.2.0 (a minor bump: new types and optional fields)

| Type | Made by | Payload |
| --- | --- | --- |
| `group.formed` | server | `groupId`, `members[]` (`participantId`, `label`), `formation`, `waitedMs` |
| `group.presence` | server | `state` (`online \| offline`): the member's live connection opened or closed |
| `chat.message` | server, sent by a browser | `messageId`, `taskId`, `text`. Stored once the server has checked it, so its `clientTs` and `clientMono` are server time (as for `questionnaire.response`). |
| `script.trigger` | server | `triggerId`, `script` (`role_swap \| explain_before_run \| turn_taking`), `reason`, `outcome` (`delivered \| logged_only \| cooldown`), `taskId`, `driverId?`, `shares?` (`participantId`, share of typed characters) |
| `script.shown` | browser | `triggerId`, `script`, `text`, `why` |
| `script.closed` | browser | `triggerId`, `reason` (`acknowledged \| dismissed \| task_changed \| session_end`), `waitedMs?` (explain before run: from the prompt to "Run now") |
| `task.open` | browser | Adds `by`: the member who moved the group to this task (group sessions only). |

Events made in the waiting room carry no `groupId`. Phase 1 and 2 events stay valid.

## 3. API (all under `/api`, validated with Zod, errors in the `ApiError` shape)

| Who | New or changed |
| --- | --- |
| Student | `POST /sessions`: in a group condition the response adds `group` (waiting, or the group with its members and your colour). `POST /sessions/:id/alone`: start alone after the wait limit. WebSocket `/api/live`. |
| Researcher | `GET /studies/:id/groups`, `GET /groups/:id` (members, their sessions and the summary), `GET /groups/:id/events` (every member's events in one list). `POST /studies/:id/participants` takes a team size with manual formation. `GET /studies/:id/live` adds the waiting room and active groups. Studies and conditions take the new settings. |

**Live messages** (text frames, `packages/shared/src/live.ts`):

- browser to server: `hello`, `chat.send`, `run.request` (may a run start, or does a prompt come first), `run.result` (output to share), `task.goto`;
- server to browser: `welcome`, `waiting`, `formed`, `members` (online and roles), `chat`, `run.allowed`, `prompt`, `run.result`, `task`, `member.finished`.

Roles stay as in Phase 2: viewers read, researchers also edit, make codes and export, admins also see the whole audit log.

## 4. Files (main additions)

```
packages/shared/src/      groups.ts (groups, formation, collaboration settings), live.ts (socket messages),
                          events/ (group.ts, chat.ts, script.ts), export rows for groups
apps/api/src/             live/ (socket server, login, rooms, Yjs sync, edit recorder, waiting room),
                          services/ (groups, scripts/{rules,engine}), routes/groups.ts,
                          support engine for groups, export additions
apps/web/src/             lib/live/ (connection, Yjs sync, Monaco binding with undo),
                          lib/study/ (group parts of the controller),
                          components/study/ (waiting room, members, chat panel, prompt card),
                          researcher Groups tab and group page, timeline lanes per member
apps/api/scripts/seed/    pairs.ts (the pair-programming demo)
docs/                     ADR 0013 (live connection), ADR 0014 (groups and attribution),
                          ethics/biometrics.md
```

**Dependencies** (all MIT, added to the catalog): `yjs` 13.6 (14 is still a prerelease), `y-protocols` and `lib0` in the API and the web app; `ws` and `@types/ws` in the API. Yjs loads only in group sessions. Not used:

- `y-websocket`: its browser side owns the socket and puts parameters in the URL, but Tunnelma needs its own messages and a first-message login on the same socket. Its server side moved to `@y/websocket-server`, which needs Yjs 14.
- `y-monaco` (last released in 2024): it imports the whole `monaco-editor` package, while Tunnelma imports only the editor and Python, and it leaves undo to Monaco, which would undo the partner's typing too. Tunnelma gets a small binding of its own (about 150 lines), with `Y.UndoManager` for undo.

## 5. Tests

- **Unit:**
  - the edit recorder: grouping per member and second, closing on another member's change, and a rebuild test in which random concurrent edits from two clients, replayed from the events, give the server's document;
  - the scripts: role rotation and timing, the explain-before-run cooldown, the turn-taking share, window and minimum, and `logged_only` where a script is set to log only;
  - the waiting room: groups of exactly the group size, only within one condition, scheduled session and team, never one member twice, and the wait limit;
  - support rules over a group's events;
  - the Monaco binding against a stand-in model: remote changes, local changes, and undo of only your own changes;
  - live message schemas, the group export rows and the group timeline lanes.
- **API integration** (real MongoDB, real sockets):
  - login: no `hello`, a wrong token, another participant's session and a solo session are all refused;
  - two clients edit one document, and the stored `code.edit` events name the right authors and rebuild the code;
  - a chat message is stored for its sender and reaches the other member;
  - the document survives its room closing and opening again;
  - a member who withdraws has their socket closed and their events deleted, and the group's other data stays.
- **End-to-end (the "done when")**, with two browser contexts:
  1. A researcher sets up a study with a pair condition (role swap every minute, explain before run and turn-taking shown) and opens it.
  2. Two students join and the waiting room forms their group.
  3. Each types a line that the other sees, and they chat both ways. One types a long stretch alone, and the turn-taking prompt appears for both.
  4. One runs: the explain-before-run prompt appears, "Run now" runs the code, and both see the result. A passing run solves the task for both. After a minute the roles swap.
  5. The researcher opens the group page (two member lanes and the shared lane) and downloads the export. Every `code.edit`, `code.run` and `chat.message` names the participant whose browser did it, there are `script.trigger` rows for all three scripts, and the headers of `groups.csv` and `group_members.csv` match the data dictionary.

  The test goes through the web server, so it also checks WebSocket forwarding, with the dev servers and with production builds in CI. It takes over a minute because of the role swap.

- The Phase 1 and Phase 2 end-to-end tests stay as they are.

## 6. Order of work (each step one or more small commits, on branch `phase-3`)

1. Check that WebSocket upgrades pass through the Next.js rewrite, in `next dev` and in the standalone build (ADR 0002 left this open). If they do not, put a small reverse proxy in front of both servers instead. Either way, record it in ADR 0013.
2. Shared schemas: groups, collaboration settings, live messages, events 1.2.0 and the export rows. Regenerate the dictionary and add the migration.
3. The live connection and rooms in the API: login, Yjs sync and saving, the edit recorder and presence.
4. The waiting room and group formation (random and manual). In the browser: the waiting room, the shared editor with cursors and undo, the shared task and shared runs. **A natural review point:** two browsers edit together.
5. Chat.
6. Scripts and prompt cards; support in groups.
7. The researcher side: condition and study settings, teams, the Groups tab, the group page and timeline, active now and data quality.
8. Export additions, the pair demo in the seed, the end-to-end test, ADRs 0013 and 0014, the biometrics note, README, PROGRESS and the data dictionary. Then stop for your review.

## 7. Risks

1. **WebSocket through the web server.** The Next.js 16.5 server has an upgrade handler that forwards rewrites to another server, but the documentation does not cover it. Step 1 tests it before anything is built on it; the fallback, a reverse proxy, changes the Docker setup.
2. **One API process.** Rooms live in memory, so Tunnelma runs a single API process, as it does now. A restart drops the sockets; browsers reconnect and the saved document carries on. Several API processes would need sticky routing, a question for the Phase 5 scale test.
3. **Edits made offline** reach the server when the browser reconnects, so their recorded time is when they arrived. The data-quality view shows the time without a connection.
4. **Edge cases of shared editing:** a reload in the middle of typing, two members changing task at once, a run of code that changed a moment ago. Task changes go through the server (the last one wins, logged with `by`), each run records the document version it ran, and the rebuild test with random concurrent edits covers the recorder.
5. **Chat is free text.** Participants may type names or other personal details, and the export keeps messages as written. The data dictionary and "What's being recorded" say so; there is no automatic filtering.
6. **Withdrawal in groups** (question 4).
7. **Size.** Phase 3 is smaller than Phase 2, but it touches the student flow throughout. The end of step 4 is a natural point for an early look.

## 8. Open questions (recommendation in brackets)

1. **How groups form.** [Random: a waiting room per condition and scheduled session, first come, first served, with new groups every session. Manual: the researcher makes codes in teams, and a team works together in every session. Wait limit 5 minutes by default (a study setting), then "Start on my own".] Not in this phase: students forming their own groups with a group code. Ask for it if your classes need it; partners chosen by students would then have to be assigned to a condition as a team.
2. **Recording edits in group sessions.** [The server records `code.edit` from the shared document, attributed to the author and in one order that rebuilds the code exactly.] Alternative: each browser records its own edits, as in solo work. That is simpler, but under concurrent typing the members' edits cannot be replayed into the exact shared code, only approximated between snapshots.
3. **Roles.** [Shown, not enforced: both members can type, and the navigator's edits are recorded, so how closely roles were followed can be measured.] Alternative: the navigator's editor is read-only.
4. **When a group member withdraws.** [Their own events (edits, runs, messages, check-ins) are deleted as in Phase 2. The shared code they helped write stays in the other members' snapshots and in the saved document, because it is also the others' work. The group keeps them as a withdrawn member. For studies with group conditions, the consent template says so in one sentence. To be confirmed with the data protection officer, like the biometrics note.]
5. **Explain before run.** [The run waits until the member presses "Run now", with no forced delay; the time between the prompt and the run is logged.] Alternative: a note beside the output that does not hold the run.

**Not in this phase:**

- groups formed by students with a group code (question 1);
- read-only navigators (question 3);
- hints over the WebSocket: the support poll stays;
- watching a group's editor live from the dashboard;
- `llm` hints addressed to groups (Phase 4);
- several API processes (Phase 5).
