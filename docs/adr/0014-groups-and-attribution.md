# ADR 0014: Groups, and whose work each event records

- Status: Accepted
- Date: 2026-12-13

## Context

In Phase 3 participants work in pairs or groups of up to four: one shared editor, one task on screen, a chat, shared runs and collaboration prompts. Research questions are about individuals in a group (who typed, who ran, who was prompted, how each felt), so every event must still belong to exactly one participant. Phase 2's progress pages, questionnaires, check-ins, withdrawal and data quality all work per participant and per session, and a study may compare solo work with groups. Recording edits is harder than in solo work: in a shared document, the browser that shows a change is not always the one that made it. The plan's decisions 1–5 ([plans/phase-3.md](../plans/phase-3.md) §8) were approved on 2026-12-12; this record states the design that follows from them.

## Decision

- **Every member keeps their own session.** A group is a record in `groups` (G001, G002, … per study) with its condition, scheduled session, how it formed, its members and when it formed and ended. The members' sessions share its `groupId`, and every event still lives in one participant's session. A study can mix solo and group conditions.
- **How groups form** is a study setting. Either a waiting room per condition and scheduled session forms groups first come, first served, anew each session, or researchers make codes in teams that work together in every session. After the wait limit a waiting participant can start alone; their session is marked `alone`.
- **Colour names, not codes.** Members appear to each other as Violet, Amber, Teal and Rose, in the order they joined. Exports carry both the pseudonymous id and the colour name.
- **The server records the shared code.** Every change to the shared document (Yjs) arrives on a logged-in socket, so the server knows its author. It writes `code.edit` events into the author's session, one member and at most one second per event, with a `docVersion` it counts per task. A change by another member closes the current event. Applying a group's `code.edit` events in `docVersion` order rebuilds the shared code exactly. Browsers in a group send no `code.edit`; the API refuses it from them.
- **Who did what:**
  - `code.run`, `code.error`, `test.result` and the run's snapshot belong to the member who pressed Run, and the others see the result marked "Run by Amber".
  - `chat.message` belongs to its sender.
  - `task.open` is logged by every member and names in `by` who moved the group.
  - The server writes the opening and 30-second snapshots of the shared code into every member's session.
- **Decisions about the group go into every working member's session**, each copy with the same `triggerId`: `group.formed`, `script.trigger` and, in groups, `support.trigger`. Each member's own browser logs what that member saw and did: `script.shown`, `script.closed`, `hint.shown`, `hint.rated` and check-ins.
- **One time axis.** A group's events are placed on the group's clock: the time since the group formed, from each member's session clock and the gap between their session starting and the group forming. Support rules in groups and the group timeline both use it, so a failed run by any member counts for the group and the limits apply to the group.
- **Collaboration scripts** (`role_swap`, `explain_before_run`, `turn_taking`) run in the server's room for each group and read runs and how much each member typed, never typing timing or the mouse ([biometrics note](../ethics/biometrics.md)). As with support, they are checked in every group condition and logged as `delivered`, `logged_only` or `cooldown`.
- **Withdrawal.** A member's own events and session are deleted as in Phase 2. The shared code stays in the other members' snapshots and in the saved document, because it is also their work, and the group lists the member as withdrawn. Once every member has withdrawn, the group and its document are deleted too. Students in group studies are told so on the consent screen and before they withdraw.

## Consequences

- Analyses that count a group's triggers must deduplicate by `triggerId`, as the data dictionary says. The group timeline and the minutes as driver in `group_members.csv` already do.
- Analyses that need a group's whole history take the events of every member's session with the group's `groupId`. The group page and `group_members.csv` do this for researchers.
- Each member's share of typed and deleted characters comes from the `code.edit` events, so typing by the navigator is recorded, and whether roles were followed can be measured.
- Edits made offline reach the server when the browser reconnects, so their recorded time is when they arrived. Data quality shows each member's time without a connection to the group.
- A withdrawn member's typing can still be read from the shared code in the others' snapshots, though no longer attributed to them. This is to be confirmed with the data protection officer, like the biometrics note.
- Rooms live in one API process ([ADR 0013](0013-live-connection.md)).
