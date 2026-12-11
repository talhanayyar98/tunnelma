# packages/tasks

Programming tasks for studies, and the Python harness that runs them.

## Task format

Each task is a folder in `tasks/`, named after its id:

| File | Contents |
| --- | --- |
| `task.yaml` | `id` (same as the folder), `title`, `language` (`python`), `difficulty` (`easy`, `medium`, `hard`), `tags` |
| `prompt.md` | The task description shown to students, in Markdown |
| `starter.py` | The code the editor starts with |
| `tests.py` | Hidden tests: functions named `test_*` that use `assert` with a helpful message |
| `solution.py` | A model solution. It never leaves the server; CI checks that it passes the tests |

A task's version is a hash of everything students see or are tested on, so editing a task gives it a new version. Each session records the versions it used.

## How a run works

The harness (`src/harness.ts`) runs the student's code as `main.py`, then the tests in a copy of its namespace. It reports printed output, the first error with its line, and a pass or fail for each test. `input()` is turned off, because tasks give their values in the code. The browser runner and the CI check use the same harness.

## Adding a task

1. Copy a task folder and rename it.
2. Edit the five files.
3. Run `pnpm --filter @tunnelma/tasks test`: it checks that the solution passes every test and that the starter code does not.
