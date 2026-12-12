# ADR 0012: Readable links for studies, task sets and sessions

- Status: Accepted
- Date: 2026-12-12

## Context

Links to studies, task sets and sessions carried UUIDs, such as `/researcher/studies/0193…/quality`. They are hard to read, to tell apart in browser history and to say aloud in a lab. Students saw the study's UUID in the address bar during a session. The ids themselves have to stay: events, exports and the audit log refer to them, and they never change.

## Decision

- **Studies and task sets get a slug**, made from the title when they are created: "Emotions in Pair Programming!" gives `emotions-in-pair-programming`. Accents are dropped, a long title is cut after a whole word (48 characters at most), and a title without letters or digits gives `study` or `task-set`. A slug already in use gets `-2`, `-3`, …. A unique index (partial, on documents that have a slug) keeps them unique.
- **A study's slug follows its title while it is a draft**, and is fixed once the study opens, so that links handed out to participants or written in notes keep working. A task set's slug is fixed when it is created.
- **Sessions are named by participant and session number, under their study:** `/researcher/studies/<study>/sessions/P001-1`, and `P001-1-a2` for a later attempt at the same session. Nothing new is stored. The page that showed a session by its id, `/researcher/sessions/<id>`, is removed.
- **Students' pages use the study's slug:** `/study/<slug>`, `/study/<slug>/session`. The browser stores the slug with the participant; a participant stored before this change is still found by the study's id.
- **The API keeps ids.** `GET /studies/:id` and `GET /task-sets/:id` also accept a slug (a slug never reads as an id). All other routes, including every change, take ids only; the web app reads the study or task set once by its link and then uses its id. `GET /studies/:id/sessions/:ref/events` finds a session by its name.
- **Old links still work.** A study or task-set link with an id loads the page and replaces the address with the slug.
- **Existing data:** migration `2026-12-003-slugs` gives every study and task set a slug, oldest first, so the older of two with the same title keeps the plain slug.

## Consequences

- Exports, events, the audit log and the data dictionary keep ids; only the export's file name uses the slug (`tunnelma-<slug>-<date>.zip`), and `study.json` gains the `slug` field.
- Renaming a draft changes its link, and links to the old slug stop working. A study that has opened is never renamed in its links, even when its title changes.
- Two saves at the same moment can pick the same slug; the unique index refuses the second, which is retried (create) or answered with 409 `slug_taken` (rename).
- The session page needs its study, so it can only be reached through the study; there is no link to a session on its own.
