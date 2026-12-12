# ADR 0010: Tasks in the database, with fixed versions

- Status: Accepted
- Date: 2026-12-11

## Context

In Phase 1 the tasks were files in `packages/tasks`, read at start-up. Phase 2 lets researchers write and change tasks in the dashboard, without touching code. A study runs for weeks, and an analysis must know exactly which task each session showed, even after the task is changed. BUILD_SPEC §6.6 asks that files and the editor use the same format.

## Decision

- **Two collections.** `tasks` holds what changes: the latest version, the status (active or archived), the reference solution and the last version that passed "Test this task". `taskVersions` holds every version as it was saved and is never changed.
- **A version is a content hash** of everything a student sees or is tested on (12 hex characters, as in Phase 1), plus a revision number (r1, r2, …) for people. Saving content that matches an earlier version points back at it. The reference solution is not part of the version: changing only the solution makes no new version.
- **"Tested" follows the code.** "Test this task" runs the reference solution and the starter code against the tests. The mark moves to a new version when the starter code, the tests and the solution are unchanged (a new description or hint, say), and is cleared when the solution changes.
- **One file format.** Each task is one YAML file, `<id>.task.yaml`, with code as block text. The bundled tasks use it, and the editor imports and exports it. The bundled tasks are imported into the database on first start (a recorded migration); later edits happen in the database.
- **Versions are fixed when a study opens.** The schedule names task sets; opening the study records the exact task version of each task. Using newer versions later is an explicit action (`POST /studies/:id/task-versions`) that is written to the audit log.
- **Sessions record their versions**, and the export includes `task_versions.csv` and the content of every version a session used (`tasks/<id>@<version>.yaml`), without the reference solution.
- **Delete or archive.** A task no study or session has used can be deleted; any other task can only be archived, because sessions point to its versions.

## Consequences

- Changing a task never changes what an earlier session showed, and an export says exactly which version each session used.
- The repository's task files are only the starting point. A team that wants its tasks in git exports them as YAML.
- Hidden tests still run in the browser, so a determined student can read them in the network panel (as in Phase 1).
