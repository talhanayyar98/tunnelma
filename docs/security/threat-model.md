# Threat model

What Tunnelma protects, from whom, and how; what it leaves to the server's owner; and every API route with who may call it. For the people who approve a deployment, such as the university's IT security or data protection officer, and for contributors. Reviewed 2026-12-18 for version 1.0.0. To report a vulnerability, see [SECURITY.md](../../SECURITY.md).

## What is worth protecting

| Asset | Where | Why it matters |
| --- | --- | --- |
| Participants' research data: code edits, runs, check-in answers, questionnaires, chat, hints, estimates; in lab studies, webcam and mouse features | MongoDB, exports, backups | Pseudonymous, but about real students; some of it is about emotions. Code and chat may contain personal details a student typed. |
| The link between a participant and their data: personal codes and participant tokens | Participants' browsers; only hashes in MongoDB | With a token, someone can act as the participant and read their progress. |
| Consent records and withdrawals | MongoDB | Whether data may be used at all. A withdrawal must hold, even after a restore. |
| Researchers' accounts | MongoDB (password hashes), login cookies | A researcher or admin can read and export whole studies. |
| The audit log | MongoDB | Shows who viewed, changed or exported what. |
| Secrets: the database passwords, model keys, the backup key | `deploy/secrets/` on the server; the backup's private key off it | Each opens the data or costs money. |
| Task content: hidden tests and reference solutions | MongoDB; tests also in students' browsers | Students could copy a solution instead of working on the task. |

## Who might attack, and how

| Who | What they might try |
| --- | --- |
| A participant, curious or annoyed | Read another participant's data, act as them, cheat on tasks, flood the API or their group, make the language model say something else. |
| Someone on the internet | Guess passwords or codes, exploit a bug or a vulnerable dependency, read traffic, frame Tunnelma in another site, overload the server. |
| A researcher beyond their role | A viewer changing or exporting a study; a researcher managing accounts. |
| Someone with a researcher's laptop or cookie | Everything that researcher may do, until the login expires or an admin deactivates the account. |
| The language model's provider | Sees what each prompt contains (ADR 0015). |
| Someone with a copy of the database or a backup | Everything in it. |
| The server's own administrators | Everything on the server. Tunnelma trusts them; the university's rules govern them. |

## Entry points

1. **The HTTP API** under `/api`, reached only through the web server (ADR 0002) and, on a server, the Caddy proxy. Every route is in the [route list](#routes-and-rate-limits) below.
2. **The live connection** `/api/live`, a WebSocket for group work (ADR 0013). The first message must carry a participant token; until then nothing is accepted.
3. **The web pages**, which run participants' Python in the browser (Pyodide) and, in lab studies, the face model (MediaPipe).
4. **The ML service**, on an internal network that only the API can reach (ADR 0016).
5. **The language model's provider**, reached by the API only, with a key it alone holds (ADR 0015).
6. **The server itself**: SSH, Docker, the files in `deploy/`, backups. Outside Tunnelma; see what the server's owner must do below.

## How Tunnelma protects them

### Participants are pseudonymous

- Participants never enter a name or email; they join with a study code and get a personal code to come back with ([participants.ts](../../apps/api/src/services/participants.ts)).
- Only SHA-256 hashes of participant tokens, personal codes and login cookies are stored, so a copy of the database gives no working logins ([tokens.ts](../../apps/api/src/services/tokens.ts)). Tokens are 256 random bits.
- Exports use pseudonymous ids and leave withdrawn participants out ([study-export.ts](../../apps/api/src/export/study-export.ts), tested in `e2e/withdraw.spec.ts`).
- Withdrawn participants' data is deleted within 10 minutes, and closed studies' data when their retention period ends ([withdrawal.ts](../../apps/api/src/services/withdrawal.ts)).

### Researchers log in, with roles

- No public sign-up: an admin creates each account, with a one-time password that its owner must change at first login. Admins can change roles, reset passwords and deactivate accounts; deactivation and a password reset end the account's logins (ADR 0005).
- Passwords are hashed with scrypt, 64 MiB per hash, and compared in constant time ([passwords.ts](../../apps/api/src/services/passwords.ts)). An unknown email takes as long as a wrong password.
- The login cookie is HttpOnly, SameSite=Lax and, on a server, Secure; it expires after `LOGIN_HOURS` (12 by default). State-changing requests that a browser marks as cross-site are refused ([auth.ts](../../apps/api/src/middleware/auth.ts)).
- Three roles, checked on every route: viewer (read), researcher (change and export), admin (also accounts and the whole audit log). The [route list test](../../apps/api/src/route-list.test.ts) checks each route against its line below: no login gets 401, a lower role 403.
- Every change, view of a session and export is in the audit log, which nothing deletes ([audit.ts](../../apps/api/src/services/audit.ts)). A restore keeps the audit log whole.

### Input is checked, and use is limited

- Every request body and query, and every JSON message on the live connection, is checked against a Zod schema from `@tunnelma/shared` before use. Bodies are at most 1 MB, event batches 512 KB, live messages limited in size too; the shared document's binary updates go only to the group's own members.
- Rate limits, in memory, answer 429 with Retry-After ([limits.ts](../../apps/api/src/limits.ts), tested in [rate-limits.test.ts](../../apps/api/src/rate-limits.test.ts)). Where nobody is logged in, only failures count, so a class behind one university address still gets in. The table is below.

### The browser

- Every page sends a content security policy that allows only Tunnelma's own origin, for scripts, connections, frames and forms, and no framing by other sites, except participant pages (`/join` and `/study/…`) by the course platforms named in `EMBED_ORIGINS`, empty by default ([ADR 0022](../adr/0022-embedding.md)). The camera is allowed only for Tunnelma itself, and the microphone, location and screen capture for nobody. Pages send `Referrer-Policy: no-referrer`; API answers send `Cache-Control: no-store` ([next.config.ts](../../apps/web/next.config.ts), tested in `e2e/hello.spec.ts`).
- In lab studies no image leaves the browser: the face model runs in a worker whose own policy and egress guard allow only its model files, and only computed features are sent. Course studies never load that code. `e2e/lab-signals.spec.ts` fails if a request goes to another origin or carries image data (ADR 0017).

### The server

- Only the Caddy proxy publishes ports (80 and 443). HTTPS with HSTS; HTTP redirects to HTTPS. Caddy keeps no access log, since client addresses are personal data ([deploy/](../../deploy/README.md)).
- The other services are on internal networks: the web app reaches only the API; the API reaches MongoDB, the ML service and the internet (for the language model); MongoDB and the ML service reach nothing outside. The CI deploy job checks this setup end to end.
- MongoDB requires passwords. The API logs in as a user that may read and write the `tunnelma` database and nothing else.
- Secrets are files under `deploy/secrets/`, readable only by the service that needs them, mounted as Docker secrets: they never appear in `docker inspect`, an image or git.
- The API's log is JSON lines without tokens, cookies, request bodies, codes or client addresses ([log.ts](../../apps/api/src/log.ts)).
- Nightly backups are encrypted with age to a public key; the private key is kept off the server, so a copy of the backups alone is useless. A restore applies withdrawals made since the backup again ([deploy/backup/](../../deploy/backup/backup.sh)).

### The code it is built from

- Every push, and every Monday, CI runs `pnpm audit --prod`, `pip-audit` on what the ML service ships, and a licence check ([audit.yml](../../.github/workflows/audit.yml)). Lock files pin every dependency; pnpm and uv refuse releases younger than a day (ADR 0001).
- The ML service gets only named features, never raw data, and cannot reach the internet. The language model gets the task, the student's code and the latest error, never ids, codes, answers, estimates, signals, chat or the reference solution, and its replies are checked before a student sees them (ADR 0015).

## What Tunnelma does not protect against

These are known and accepted, or left to whoever runs the server.

- **Students can read the hidden tests.** Code runs in the browser, so a determined student can find the tests the task checks against. Tunnelma is for research and practice, not for graded exams. Reference solutions never reach the browser.
- **Researchers can take data out.** A researcher can export whole studies; that is their job. The audit log records each export.
- **No second factor or single sign-on** for researchers yet. Use long, unique passwords; university single sign-on can be added later (ADR 0005).
- **Rate limits are per process and in memory.** A restart forgets them, and they do not stop a distributed attack; that is the network's job.
- **Student code is sent to the language model as written** when generated hints are on, including any personal details a student typed. A local model keeps it on the university's servers (ADR 0015).
- **The server's administrators can read everything.** Tunnelma does not encrypt the database itself.

The server's owner must:

- keep the operating system and Docker updated, allow SSH only with keys, and open only ports 80 and 443 (22 only from the university's network);
- encrypt the server's disks, or use a service that does, such as CSC's ePouta for sensitive data;
- keep the backup's private key off the server, copy backups to other storage, and practise a restore;
- update Tunnelma when a release fixes a vulnerability (see [SECURITY.md](../../SECURITY.md)), and turn on GitHub's Dependabot alerts in a fork;
- deactivate the accounts of researchers who leave the project.

## Routes and rate limits

"Who" is the least that may call a route: a viewer route is open to researchers and admins too. Every route checks its input against a schema. The live connection, `/api/live`, takes a participant token in its first message and has the `live` and `chat` limits. While a researcher still has a one-time password, every researcher route but `/api/auth/me` and `/api/auth/password` answers 403 `password_change_needed` (ADR 0020).

<!-- prettier-ignore-start -->
<!-- routes: written by `pnpm routes` from apps/api/src/route-list.ts -->

| Method | Path | Who (at least) | Limit |
| --- | --- | --- | --- |
| GET | `/api/health` | anyone |  |
| GET | `/api/time` | anyone |  |
| POST | `/api/auth/login` | anyone | login |
| POST | `/api/auth/logout` | anyone |  |
| GET | `/api/join/:code` | anyone | codes |
| POST | `/api/participants` | anyone | codes |
| POST | `/api/participants/login` | anyone | codes |
| GET | `/api/participants/me` | participant |  |
| POST | `/api/participants/me/withdraw` | participant |  |
| POST | `/api/sessions` | participant |  |
| POST | `/api/sessions/:id/end` | participant |  |
| POST | `/api/sessions/:id/support` | participant | support |
| POST | `/api/sessions/:id/questionnaires` | participant |  |
| POST | `/api/events` | participant | events |
| GET | `/api/auth/me` | viewer |  |
| POST | `/api/auth/password` | viewer | login |
| GET | `/api/studies` | viewer |  |
| GET | `/api/studies/:id` | viewer |  |
| GET | `/api/studies/:id/conditions` | viewer |  |
| GET | `/api/studies/:id/participants` | viewer |  |
| GET | `/api/studies/:id/questionnaires` | viewer |  |
| GET | `/api/studies/:id/sessions` | viewer |  |
| GET | `/api/studies/:id/sessions/:ref/events` | viewer |  |
| GET | `/api/studies/:id/quality` | viewer |  |
| GET | `/api/studies/:id/live` | viewer |  |
| GET | `/api/studies/:id/groups` | viewer |  |
| GET | `/api/studies/:id/groups/:code` | viewer |  |
| GET | `/api/studies/:id/llm/usage` | viewer |  |
| GET | `/api/sessions/:id/events` | viewer |  |
| GET | `/api/groups/:id` | viewer |  |
| GET | `/api/audit` | viewer |  |
| GET | `/api/tasks` | viewer |  |
| GET | `/api/tasks/:id` | viewer |  |
| GET | `/api/tasks/:id/versions/:version` | viewer |  |
| GET | `/api/tasks/:id/yaml` | viewer |  |
| GET | `/api/task-sets` | viewer |  |
| GET | `/api/task-sets/:id` | viewer |  |
| GET | `/api/task-sets/:id/yaml` | viewer |  |
| GET | `/api/llm/providers` | viewer |  |
| GET | `/api/llm/prompts` | viewer |  |
| GET | `/api/ml/models` | viewer |  |
| POST | `/api/studies` | researcher |  |
| PATCH | `/api/studies/:id` | researcher |  |
| POST | `/api/studies/:id/join-code` | researcher |  |
| POST | `/api/studies/:id/task-versions` | researcher |  |
| POST | `/api/studies/:id/conditions` | researcher |  |
| PATCH | `/api/conditions/:id` | researcher |  |
| DELETE | `/api/conditions/:id` | researcher |  |
| POST | `/api/studies/:id/participants` | researcher |  |
| POST | `/api/participants/:id/withdraw` | researcher |  |
| POST | `/api/studies/:id/questionnaires` | researcher |  |
| PUT | `/api/questionnaires/:id` | researcher |  |
| DELETE | `/api/questionnaires/:id` | researcher |  |
| GET | `/api/studies/:id/export` | researcher | exports |
| POST | `/api/studies/:id/llm/try` | researcher | llmTry |
| POST | `/api/tasks` | researcher |  |
| POST | `/api/tasks/import` | researcher |  |
| PUT | `/api/tasks/:id` | researcher |  |
| DELETE | `/api/tasks/:id` | researcher |  |
| POST | `/api/tasks/:id/archive` | researcher |  |
| POST | `/api/tasks/:id/restore` | researcher |  |
| POST | `/api/tasks/:id/tested` | researcher |  |
| POST | `/api/task-sets` | researcher |  |
| PUT | `/api/task-sets/:id` | researcher |  |
| POST | `/api/task-sets/:id/archive` | researcher |  |
| POST | `/api/task-sets/:id/restore` | researcher |  |
| GET | `/api/researchers` | admin |  |
| POST | `/api/researchers` | admin |  |
| PATCH | `/api/researchers/:id` | admin |  |

| Limit | At most | Against |
| --- | --- | --- |
| login | 10 failures per address and email in 15 min | guessing a password |
| codes | 100 failures per address in 5 min | guessing a study code or a personal code |
| events | 120 requests per participant in 1 min | flooding the database; the browser sends a batch every 2 s |
| support | 60 requests per participant in 1 min | load; the browser asks every 5 s |
| live | 600 messages per live connection (one per session) in 10 s | flooding the other members; typing makes many messages |
| chat | 20 messages per live connection (one per session) in 1 min | chat spam; more are dropped |
| exports | 10 requests per researcher in 10 min | load; an export reads every event of a study |
| llmTry | 20 requests per researcher in 10 min | the language model's cost |

<!-- routes: end -->
<!-- prettier-ignore-end -->
