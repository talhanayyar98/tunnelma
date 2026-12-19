# Integrations

How Tunnelma could connect to the systems around a study: course platforms, lab sensors and other programming languages. For each option: what it would take, what it would change for pseudonymity, and how to test it. One is built (links and embedding); the others are explored, so that a later phase or another team can pick them up.

| Option | Status | Changes pseudonymity? |
| --- | --- | --- |
| [Links and embedding from TIM or Moodle](#links-and-embedding-from-a-course-platform) | **Built** | No |
| [LTI 1.3 launch from Moodle](#lti-13-launch-from-moodle) | Explored | Yes: links platform accounts to participants |
| [A Lab Streaming Layer bridge](#a-lab-streaming-layer-bridge) | Explored | No, but adds sensor data outside Tunnelma |
| [A runner for other languages, such as C#](#a-runner-for-other-languages-such-as-c) | Explored | No |

## Links and embedding from a course platform

Most course studies only need students to get from the course page to the study, without typing a code. Two ways, both keeping Tunnelma as pseudonymous as before: the platform never tells Tunnelma who the student is, and Tunnelma never tells the platform anything.

### A link

Every study has a join link, `https://<server>/join/<code>`, on its Setup tab (**Copy link**). It opens the consent page of that study directly. Put it on the course page:

- **Moodle:** add a **URL** resource with the link, displayed as "Open" or "In pop-up".
- **TIM:** a link in the course document.

Students who come back later use the same link: their browser remembers them, or they choose **I have a personal code**.

### Embedding

A course platform can show study pages inside its own page, in a frame, if the server allows it. Set `EMBED_ORIGINS` in `deploy/.env` to the platform's address (several separated by commas), then rebuild:

```sh
EMBED_ORIGINS=https://tim.jyu.fi,https://moodle.uni.fi
sudo docker compose -f deploy/compose.yml up -d --build
```

- Only **participant pages** (`/join` and `/study/…`) may be framed, and only by those origins. The researcher dashboard can never be framed, which protects researchers from clickjacking.
- The setting is fixed when the web app is built, like the rest of its security headers; hence `--build`.
- **Moodle:** a URL resource with "Embed" as its display. **TIM:** an iframe in the document, where your TIM allows one; ask its administrators which way it supports.
- **Lab studies open in their own tab.** A camera inside a frame needs the platform page's permission, which Tunnelma cannot give; a framed lab study with webcam or mouse features shows a link that opens it in a new tab instead, both on the consent page and when a returning participant starts a session.
- **Browsers keep framed pages' memory apart.** A student who joined inside the platform is remembered there, but not when opening Tunnelma directly, and the other way round. Their personal code works in both.
- Give the frame room: a task needs about 1000 by 700 pixels. Students can always open the study in its own tab.

**Tested by** end-to-end tests (`embed.spec.ts`) that serve a stand-in course page from an allowed origin and join a study inside its frame; check that participant pages let only that origin frame them and the dashboard lets none; check that a framed lab study offers its own tab instead of the consent form; and check that a lab participant who comes back inside the frame continues the same session in a tab of its own. Unit tests check that a mistyped setting (a path, plain http to another computer, a wildcard) stops the build.

## LTI 1.3 launch from Moodle

[LTI 1.3](https://www.imsglobal.org/spec/lti/v1p3/) lets a student start a tool from a Moodle activity without any code: Moodle signs a launch message (an OpenID Connect login followed by a signed JWT) that says which course, which activity and which user.

**What it would take**

- Registration: Tunnelma as an external tool in Moodle (client id, deployment id, Tunnelma's login and launch URLs, its public key set), and Moodle's issuer and key set stored in Tunnelma, per study or per deployment.
- Three routes: the login initiation, the launch (verify the JWT's signature, issuer, audience, nonce and expiry), and the public key set.
- Mapping a launch to a participant: the platform's user id (`sub`) and the context id point to one participant of one study. The first launch shows the consent page; later ones go straight to the study.
- Optionally, LTI Advantage's grade service to mark the activity done in Moodle. Not needed for research.

**What it changes for pseudonymity.** Moodle can be set to share neither names nor emails, but every launch still carries `sub`, a stable id of the student's Moodle account. Tunnelma would have to keep it (or a keyed hash of it) to recognise the student next time, so anyone with Moodle's database could link a participant to a person. Today nobody can: Tunnelma holds no link to identities. That needs the data protection officer's view, and the privacy notice and consent text would change. Keeping only a keyed hash (HMAC with a secret that never leaves the server) limits it to someone with both databases and the secret.

**How to test it.** A local Moodle in Docker with an LTI 1.3 tool registration, and an end-to-end test that launches from a Moodle activity. IMS's reference implementation and certification suite check the protocol details.

**Recommendation.** Build it only if a study needs it and the data protection officer agrees; links and embedding cover course studies without it.

## A Lab Streaming Layer bridge

Lab studies sometimes add sensors that Tunnelma does not record, such as EEG, eye trackers or skin conductance. [Lab Streaming Layer](https://labstreaminglayer.org) (LSL) is the usual way to record them on one clock: each device streams over the lab network, and LabRecorder writes all streams to one XDF file with synchronised timestamps.

**What it would take.** Browsers cannot open LSL streams, so a small bridge program would run on the lab computer:

1. In lab studies that enable it, the study page also sends each event, as it is logged, to the bridge on the same computer (a WebSocket on `127.0.0.1`). The page's security policy would allow that one local address for those studies only.
2. The bridge (Python with `pylsl`) publishes the events as an LSL marker stream, timestamped with LSL's clock on arrival, so LabRecorder records them next to the sensors.
3. The bridge also publishes clock pairs (`clientMono` against LSL time) every few seconds, so an analysis can align every Tunnelma event, not only those the bridge saw, with the sensor streams.

The events still go to Tunnelma as now; the bridge adds a copy. The export gains nothing new; the XDF file is the lab's.

**Pseudonymity.** Unchanged for Tunnelma. The bridge knows the participant code, and sensor files should be named by it; how they are stored, and that they are biometric data, belongs in the data management plan and the DPIA.

**How to test it.** A unit test of the bridge with a fake LSL outlet; then in a lab: run LabRecorder with the bridge and one sensor, do a session, and check in the XDF that markers line up with the sensor stream within a few milliseconds.

## A runner for other languages, such as C#

Python runs inside the student's browser (Pyodide), so code never needs a server to run, and a class adds no load. Other languages need another runner behind the same interface (`CodeRunner` in `apps/web/src/lib/runner/types.ts`): `ready()`, `run(code, tests)` returning the output, the error and the test results, and `dispose()`. Tasks have a `language` field, now always `python`.

**Two ways for C#**

- **In the browser**, with .NET compiled to WebAssembly and the Roslyn compiler. Code stays on the student's device and the server's load stays the same, but the download is tens of megabytes and the first compile takes seconds; worth measuring on school computers.
- **On a server**: a runner service compiles and runs each submission in a sandbox (a container without network, with limits on CPU, memory, processes and time, and a read-only file system; gVisor or nsjail for stronger isolation). Fast on the client, but running students' code on a server is the riskiest thing Tunnelma would do, and a class running code every minute needs several cores of its own. It should be a separate service on its own network, never next to the database.

**Tests and hints.** Hidden tests would be C# test methods run by a small harness that reports results in the same shape as the Python harness; scripted hints work unchanged; the generated-hint prompts would need the language named.

**Pseudonymity.** Unchanged: code already goes to the server as snapshots. A server-side runner should keep nothing after a run.

**How to test it.** The task test harness that runs every bundled task's solution and starter code (`packages/tasks`) would run C# tasks the same way; the end-to-end tests would solve one C# task. For a server runner, add tests that code cannot reach the network, the file system or other runs.
