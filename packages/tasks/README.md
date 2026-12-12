# packages/tasks

Programming tasks for studies, and the Python harness that runs them.

## Task format

Each task is one YAML file in `tasks/`, named `<id>.task.yaml`. The dashboard's task editor imports and exports the same format, so a task can move between the repository and a running Tunnelma unchanged.

| Field | Contents |
| --- | --- |
| `format` | Always `tunnelma-task/1` |
| `id` | Lowercase words joined by hyphens; the same as the file name |
| `title`, `language` (`python`), `difficulty` (`easy`, `medium`, `hard`), `tags` | Shown to researchers; the title also to students |
| `prompt` | The task description shown to students, in Markdown |
| `starterCode` | The code the editor starts with |
| `exampleTests` | Optional tests students can read. They run together with the hidden tests |
| `tests` | Hidden tests: functions named `test_*` that use `assert` with a helpful message |
| `hints` | Scripted hints, given in this order in conditions with scripted support. They stay on the server until a hint is given |
| `solution` | A reference solution. It never reaches students; CI checks that it passes the tests |

A task set (`format: tunnelma-task-set/1`) has a `title`, a `description` and a list of `tasks` with the same fields, without `format`.

A task's version is a hash of everything students see or are tested on, plus the hints, so editing a task gives it a new version. The reference solution is not part of the version. Each session records the versions it used.

## How a run works

The harness (`src/harness.ts`) runs the student's code as `main.py`, then the tests in a copy of its namespace. It reports printed output, the first error with its line, and a pass or fail for each test. `input()` is turned off, because tasks give their values in the code. The browser runner and the CI check use the same harness.

## Adding a task

1. Copy a task file and rename it, keeping the id inside the same as the file name.
2. Edit the fields.
3. Run `pnpm --filter @tunnelma/tasks test`: it checks that the solution passes every test and that the starter code does not.
