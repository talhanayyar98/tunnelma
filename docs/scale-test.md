# Scale test

Can one Tunnelma server carry a class? The load test plays 100 students, 60 working alone and 20 pairs, for a 30-minute session against a running Tunnelma, and checks afterwards that every event arrived exactly once. This page describes the test, the machine it ran on, and what it measured.

**Summary.** On a laptop running the production builds, a class of 100 students (60 alone, 20 pairs) worked for 30 minutes without a single failed request, and every event the server accepted was stored exactly once. Event uploads and support polls were answered in 13–20 ms at the median and about 100 ms at the 95th percentile. The API used 14 % of one core and MongoDB 0.6 of a core on average. A class of 200 for 10 minutes went the same way, with the API at 20 % of one core. These numbers support a class of 200 on a server with 2 virtual CPUs and 4 GB of memory, with room to spare; the one API process is far from its limit of one core. Run the test on the planned server before relying on that.

## What the test does

`pnpm load` ([apps/api/scripts/load/](../apps/api/scripts/load/)) logs in as a researcher and opens two course studies: one for students working alone, with scripted hints, and one for pairs, with chat, the explain-before-run prompt and the turn-taking nudge. Both estimate students' states once a minute with the `course-v1` model. Every session has all seven bundled tasks.

Then it plays the class through the web server's `/api` and live connection, the way browsers use them:

- **Students arrive** at random over the first two minutes, open the join page and join with the study code, all from one address. Many universities put a whole class behind one address, and the limits by address count only failed attempts (plan §14, risk 3).
- **Each student works through sessions the seed script's simulator planned**, in real time: reading, typing, running code (the simulator runs Python for real, so runs fail and pass), check-ins, looking away, and finishing or giving up. Students who finish before the class ends start the next session after a short pause, as a fast student gets another worksheet, so the load lasts the whole 30 minutes. A few students reload the page, lose the network for a while or close the tab.
- **Events go to `POST /api/events` in batches every 2 s**, as the browser's uploader sends them (the plan said 5 s; the browser uses 2 s). Some batches are sent twice on purpose, as after a lost answer. The **support poll** runs every 5 s, and the hints it brings are shown, rated and closed.
- **Pairs** wait in the waiting room on the live connection until the server forms the group. Then one member types: every key goes into the shared document as its own change, with a cursor update, and each run asks the server first (and waits for "Run now" after an explain prompt). The other member moves their cursor now and then, chats, and has their own check-ins and page events. In pairs every keystroke goes through the server, so they are the heaviest part of the class.
- **A researcher watches** each study's live view, which refreshes every 10 s.
- **When the class ends**, everyone still working leaves. The test then downloads both studies' exports and compares them with what the students logged.

What it does not cover: Python runs in each student's browser (Pyodide), so it adds no server load and is not played. Webcam and mouse signals (lab studies) and generated hints (a language model) are not part of the class. A generated hint takes as long as the model needs, but it is written in the background and does not hold up any request.

## What it measures

- **Latency and errors per route**, through the web server, to the end of the answer: median, 95th and 99th percentile, and the largest.
- **The live connection:** how long a run waits for the server's go-ahead, and how long students wait for their group.
- **From an event to its storage:** from the moment a student logs an event to the time the server stored it (the export's `serverTs`). This includes up to 2 s of waiting for the next batch, by design. Separately, from sending the batch to storing the event.
- **Lost and duplicated events:** every event the server accepted must be in the export once; nothing else from students may be there; batches sent twice must come back as duplicates; and no event the server makes (group events, prompts, estimates) may be stored twice.
- **CPU and memory** of each container, from `docker stats` every 10 s, and of the load generator itself, so that a busy generator does not pass for a slow server. Processes outside Docker were sampled with `ps` every 10 s for the runs below.

The test fails if any event was lost, refused or stored twice, or a student could not take part. Slow answers do not fail it: they are what it reports.

## Where it ran

On 19 December 2026, at commit `e9ad741` (the last 200-student run with the fix described below), on a laptop: an Apple M1 with 8 cores and 8 GB of memory, macOS 26.6. The production builds ran directly on it: the API (`node dist/index.cjs` with `NODE_ENV=production`), the web server (`next start`) and the ML service (uvicorn), with MongoDB 8.3 in Docker Desktop (a virtual machine with 8 cores and 3.9 GB). The load generator ran on the same laptop, and every student came from one address.

The laptop is not a server, and it was busy: other projects' containers ran in the same Docker machine, and macOS had moved several GB of memory to swap. CPU times are reliable; memory figures of the processes outside Docker are lower bounds, since macOS does not count compressed memory. No virtual machine like the planned server was available (plan, decision 11): **run the test on the server itself before the first large class.**

**The full Docker stack was tried first, and stopped.** Run from production images in the same 3.9 GB Docker machine, next to the other projects' containers, the stack ran out of memory two minutes into the class: the machine swapped, queries that read one document took a second, answers took up to 19 s, and the web server lost connections to the API (`ECONNRESET`, answered as 500). Those numbers measured a starved machine, not Tunnelma, so the run was stopped and repeated as above. The lesson for a server holds anyway: give it memory to spare and run nothing else on it.

## Results: 100 students for 30 minutes

The class as planned: 60 solo students and 20 pairs, arriving over the first 2 minutes, 273 sessions in all: 174 finished, 96 left (94 of them because the class ended) and 3 closed the tab.

**Requests,** through the web server, in milliseconds to the whole answer:

| Route | Requests | Errors | Median | 95th | 99th | Max |
| --- | --: | --: | --: | --: | --: | --: |
| `POST /api/events` (a batch every 2 s) | 25,310 | 0 | 13 | 76 | 277 | 1,176 |
| `POST /api/sessions/:id/support` (every 5 s) | 30,490 | 0 | 20 | 104 | 317 | 1,453 |
| `GET /api/time` (clock sync) | 9,406 | 0 | 1.6 | 6.3 | 21 | 244 |
| `GET /api/join/:code` | 100 | 0 | 12 | 30 | 55 | 164 |
| `POST /api/participants` (joining) | 100 | 0 | 17 | 40 | 52 | 75 |
| `POST /api/sessions` (starting) | 279 | 0 | 22 | 87 | 226 | 640 |
| `POST /api/sessions/:id/end` | 270 | 0 | 12 | 98 | 122 | 135 |
| `GET /api/studies/:id/live` (researcher, every 10 s) | 358 | 0 | 78 | 267 | 563 | 738 |
| `GET /api/studies/:id/export` (after the class) | 2 | 0 |  |  |  | 5,587 |
| Live connection: opening it | 107 | 0 | 3.7 | 12 | 16 | 21 |
| Live connection: a run's go-ahead | 661 | 0 | 1.7 | 9.7 | 53 | 161 |

The live connection carried 29,799 keystrokes into shared code and 32,430 cursor moves from the pairs, and as many again out to their partners, plus 395 chat lines and 434 collaboration prompts.

**Events:**

|                                                             |    Solo study |    Pair study |
| ----------------------------------------------------------- | ------------: | ------------: |
| Sessions                                                    |           166 |           107 |
| Events in the export                                        |        41,398 |        19,110 |
| of which made by the server                                 |         1,642 |        11,404 |
| Accepted but missing, or stored twice                       |             0 |             0 |
| From logging to storage, median / 95th percentile           | 0.6 s / 1.9 s | 0.9 s / 1.9 s |
| From sending the batch to storage, median / 99th percentile | 8 ms / 197 ms | 8 ms / 205 ms |
| Events per session                                          |           249 |           179 |
| Export (zip) per session                                    |        33 KiB |        24 KiB |

Every event the server accepted was in the export exactly once, and no event was refused. The 932 events sent a second time on purpose were all answered "duplicate". The longest time from logging to storage, 27 s, was a student who lost the network on purpose and sent the events when it came back. The time from logging to storage includes up to 2 s of waiting for the next batch, by design.

**The server's share of the laptop,** sampled every 10 s (100 % is one core):

| Process             | CPU average | CPU, busiest 10 s |       Memory, largest |
| ------------------- | ----------: | ----------------: | --------------------: |
| API                 |        14 % |              20 % | 149 MiB (lower bound) |
| Web server          |         4 % |               6 % |  91 MiB (lower bound) |
| ML service          |         1 % |               1 % |  25 MiB (lower bound) |
| MongoDB (in Docker) |        61 % |             278 % |               665 MiB |
| Load generator      |         8 % |                   |               186 MiB |

The load generator's timers ran at most 26 ms late at the 99th percentile, so it kept up. MongoDB's readings in Docker Desktop jump even when nothing happens (up to 74 % in a few idle samples after the class), so its average says more than its peak.

**The database** grew by 38.6 MB of documents for the 60,508 events, stored compressed in 13.5 MB plus 8.6 MB of indexes: about 7.5 KB on disk per student-minute.

**The waiting room** formed a group within 1 s at the median, but 19 s at the 95th percentile and up to 71 s: that is when partners arrived or finished their last session, set by the simulated class, not the server.

## Results: 200 students for 10 minutes

Twice the class: 120 solo students and 40 pairs, arriving over the first 2 minutes, for 10 minutes. The first run had 2 errors, which led to a fix; the second was cut short when the laptop went to sleep; the numbers below are from the third, after the fix.

| Route                              | Requests | Errors | Median | 95th | 99th | Max |
| ---------------------------------- | -------: | -----: | -----: | ---: | ---: | --: |
| `POST /api/events`                 |   16,227 |      0 |    7.6 |   21 |  243 | 497 |
| `POST /api/sessions/:id/support`   |   19,703 |      0 |     11 |   28 |   47 | 160 |
| `POST /api/participants` (joining) |      200 |      0 |     13 |   30 |   56 | 136 |
| `POST /api/sessions` (starting)    |      273 |      0 |     14 |   32 |   69 | 119 |
| `GET /api/studies/:id/live`        |      122 |      0 |     37 |  102 |  145 | 188 |
| Live connection: a run's go-ahead  |      463 |      0 |    1.1 |  3.6 |   12 |  47 |

39,703 events in 262 sessions, none missing, refused or stored twice; 589 events sent twice on purpose were all answered "duplicate".

| Process             | CPU average | CPU, busiest 10 s |
| ------------------- | ----------: | ----------------: |
| API                 |        20 % |              23 % |
| Web server          |         8 % |               9 % |
| ML service          |         1 % |               1 % |
| MongoDB (in Docker) |        41 % |             144 % |

Twice the students made twice the requests a minute, and the API's CPU grew by about half. The answers were faster than in the 100-student run, probably because the laptop had less else to do late in the evening: compare runs on the same machine at the same time, not across days.

**The first run's 2 errors** were uploads that the web server answered with 500 after losing its connection to the API (`ECONNRESET`); the students' browsers sent them again and nothing was lost. The API had logged every request it received, and these two were not among them: the web server had sent them on connections the API was just closing. Node's agent, which the web server's forwarding uses, keeps an idle connection for 5 s, or for a second less than the server announces; the API closed idle connections after 5 s. When the web server's event loop ran late, it could still pick a connection the API had closed a moment before. The API now keeps idle connections for 65 s (`apps/api/src/keep-alive.ts`), so the web server always closes them first. The same reset, most likely, once failed an end-to-end test in a dev server busy compiling pages.

## What it means for a server

- **CPU and memory:** 2 virtual CPUs and 4 GB of memory carry a class of 200, with MongoDB the largest user of both. Run nothing else on the server.
- **One API process** (ADR 0013) used a fifth of its one core for 200 students. Classes much larger than that should be tested before they are run; spreading the API over several processes would be a change of its own.
- **Disk:** about 7.5 KB per student-minute in the database, compressed, with its indexes. A course of 100 students with ten 90-minute sessions adds about 0.7 GB. Backups hold the documents compressed, without the indexes.
- **Network:** each student downloads about 7 MB (Python for the browser) the first time, then sends about 15 KB a minute; pairs also exchange every keystroke over the live connection.

## Found and fixed on the way

- **Lookups by token ignored their index.** A first run showed MongoDB reading every participant to find the one a request's token belongs to. The unique indexes on tokens, personal codes and slugs are partial (only text values), and MongoDB uses a partial index only when the query itself says the value is text. Every such lookup now does (`stringValue` in `apps/api/src/db/index.ts`), and a test checks the query plans.
- **Requests lost between the web server and the API**, 2 in 43,000 at 200 students: the API now keeps idle connections open longer than the web server does (see above).
- **The load generator found its own races,** such as a support poll still on its way when the session ended; the browser already waited for it.
- **Nothing was lost when MongoDB went down.** In a trial run, while a Docker image was building in the same machine, the development MongoDB was killed for lack of memory and restarted on its own. Requests failed for a while, the students' uploads tried again, and the export still had every accepted event exactly once.

## Running it

Against a test server, never one in use: it creates a task set and two open studies called "Load test …".

```sh
# The stack from production images, and a researcher account for the test
docker compose up --build --detach --wait
docker compose exec -e RESEARCHER_PASSWORD=… api node dist/create-researcher.cjs \
  --email load@example.org --name "Load test" --role admin

LOAD_EMAIL=load@example.org LOAD_PASSWORD=… pnpm load --docker tunnelma-
```

| Option | Default |  |
| --- | --- | --- |
| `--url` | `http://127.0.0.1:3000` | The web server students use. |
| `--minutes` | 30 | How long the class lasts. |
| `--solo`, `--pairs` | 60, 20 | Students working alone, and pairs. |
| `--arrival` | 2 | Minutes over which students arrive. |
| `--model` | `course-v1` | The state model both studies use; `none` turns estimation off. |
| `--resend` | 0.02 | Share of event batches sent twice on purpose. |
| `--seed` | 20261219 | The same seed plans the same class. |
| `--docker` |  | Containers whose names contain this are sampled with `docker stats`. |
| `--out` |  | Also writes the results as JSON to this file. |

The results are printed as Markdown. Against the production stack in `deploy/` the URL is `https://` your host; for a test server with Caddy's own certificates, trust its root certificate for the run:

```sh
docker compose -f deploy/compose.yml cp proxy:/data/caddy/pki/authorities/local/root.crt caddy-root.crt
NODE_EXTRA_CA_CERTS=caddy-root.crt LOAD_EMAIL=… LOAD_PASSWORD=… pnpm load --url https://your-host
```

Run the load generator on another machine than the server if you can, and watch its own CPU line in the results: a generator that runs late makes the server look slower than it is.

CI runs a short version on every push, 6 solo students and 2 pairs for 2 minutes against the compose stack, so the script keeps working; it fails on the same data problems.
