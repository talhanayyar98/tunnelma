# Phase 5 plan: real-world readiness

Goal (BUILD_SPEC §7): a researcher who has never seen the project can deploy it, set up a study, run a pilot with real participants and analyse the export, using only the docs.

Phase 4 is in PR #9. This plan is waiting for your approval. It changes the data model (§10), and the hosting decisions in §12 are yours to make.

## 1. Overview

Three parts, each ending at a review point:

| Part | What | Spec items |
| --- | --- | --- |
| A. Deploy and secure | Production stack with HTTPS, database passwords, backups, logs; security headers, rate limits, dependency scanning, accounts, threat model | 1, 2 |
| B. Participants | Finnish for everything participants see, accessibility checks and fixes, the privacy and ethics pack | 3, 4 |
| C. Evidence and handover | Load test, researcher guide and sample notebook, integrations, open-source files, version 1.0.0 | 5–8 |

What exists already: production images for the web app, API and ML service with health checks (ADR 0003), roles (ADR 0005), limits on login and join attempts, a CSP on study pages, the MIT licence, and the event schema's own version (1.3.0).

## 2. Deployment (spec item 1)

- **A `deploy/` folder** for servers, next to the development `docker-compose.yml`:
  - `compose.yml`: a Caddy proxy, the web app, the API, the ML service, MongoDB and a backup job. Only the proxy publishes ports (80 and 443); everything else is on internal networks.
  - `setup.sh`: checks Docker, asks for the server's name, writes `deploy/.env` and creates the secrets with random values. After that, one command starts it: `docker compose -f deploy/compose.yml up -d --build`.
  - Images are built on the server from a release tag. Updating is: check out the new tag, run the same command. Migrations already run when the API starts.
- **HTTPS:** Caddy gets certificates automatically when the server has a public name and ports 80 and 443 are open. On an internal network (such as ePouta), it uses the university's certificate files instead. HSTS on, `COOKIE_SECURE` on.
- **MongoDB with passwords:** an app user that can read and write the Tunnelma database only, and an admin user for backups. Today the development database has no password; that stays, since it is bound to 127.0.0.1.
- **Backups:** a nightly `mongodump` archive, compressed and encrypted with an [age](https://age-encryption.org) public key, kept for 14 days. The private key stays off the server. `deploy/restore.sh` restores one. The guide covers copying backups off the server.
- **Logs:** the API writes one JSON line per request (time, level, method, route pattern, status, duration, request id) and per error, to stdout; Docker rotates them. Logs never hold tokens, cookies, request bodies, codes, participant ids or IP addresses: withdrawal cannot delete what is in logs. A small logger of our own (no dependency); Caddy logs errors only.
- **Health:** the existing health checks, plus one for the proxy. The guide shows how to point an outside uptime check at `/api/health`.

## 3. Security (spec item 2)

- **Headers on every page,** not only study pages: a CSP that allows only Tunnelma's own origin (Monaco, Pyodide and MediaPipe are self-hosted), `frame-ancestors 'none'` unless embedding is turned on (§8), `Referrer-Policy: no-referrer`, a `Permissions-Policy` that allows the camera only on study pages, and `Cache-Control: no-store` on research data and exports.
- **Rate limits,** in memory like the existing ones (one API process, ADR 0013), with `Retry-After`:
  - by participant token: event uploads, the support poll and live messages;
  - by researcher: exports and "Try a hint";
  - by address only where nobody is logged in (join and login). A class of 100 behind one university address must still get in, so those limits count failures, not requests.
  - The browser's event queue already retries after a 429.
- **Input validation:** every route already validates with Zod. A test lists every API route with its role and limit, and fails when a route is added without them; the threat model shows the list.
- **Dependency scanning:**
  - `pnpm audit --prod` and `pip-audit` for the ML service, in CI on every push and weekly.
  - The study kit's licence check: only permissive licences in shipped code, no GPL or AGPL anywhere.
  - GitHub's Dependabot alerts are a repository setting; the guide says how to turn them on.
- **Accounts** (decision 6): researchers change their own password, and admins manage accounts in the dashboard (create with a one-time password, change role, deactivate, reset a password). Every change is in the audit log. Today accounts can only be created from the command line, and nobody can change a password.
- **Secrets** (decision 4): the API and MongoDB read secrets from files (`GEMINI_API_KEY_FILE` and the like, mounted as Docker secrets), so they do not show in `docker inspect`. The files are readable by root only and never in git or an image. The guide covers rotation. Tunnelma itself stores no keys in the database.
- **Threat model** (`docs/security/threat-model.md`): what is worth protecting, who might attack it and how, entry points (routes, the live connection, the ML service, the LLM provider) and the mitigations, with links to the code and tests. `SECURITY.md` says how to report a vulnerability.

## 4. Privacy and ethics pack (spec item 3)

Templates in `docs/ethics/`, in English and Finnish, built on the study kit's privacy page (reuse plan) and the two existing notes:

| File | For |
| --- | --- |
| `privacy-notice.md` | The GDPR information for participants: controller, purposes, legal basis, data per mode, recipients (the LLM provider, if used), retention (backups included), rights, withdrawal and contacts. The researcher fills in the brackets. |
| `consent.md` | Consent texts for course and lab studies, with the optional parts (webcam, mouse, generated hints, group work). The app already adds its own sentences about groups and the LLM. |
| `data-management.md` | Inputs for a data management plan: what is collected (from the data dictionary), where, for how long, who can see it, formats and deletion. |
| `dpia-summary.md` | A summary for the data protection impact assessment: the processing, why it is needed, risks and mitigations (from the threat model and the biometrics note), what remains. |
| `modes.md` | Course and lab mode for an ethics board, without code: what each records, what is inferred, and why. |

Each says that it helps with ethics review and does not replace it or legal advice.

## 5. Language and accessibility (spec item 4)

### Finnish (decision 8)

- **A study chooses the language its participants see** (`en` or `fi`), fixed once it opens. Everyone in a study then sees the same wording, and the researcher writes the consent text and tasks in that language. Generated hints already have a language setting; it will follow the study's language by default.
- **Everything a participant sees** is translated: joining, consent, the camera check, the task view, check-ins, hints, questionnaires' built-in parts, "What's being recorded", withdrawal and error messages. The study kit's Finnish wording is a head start.
- **The researcher dashboard stays in English** in this phase.
- **No library:** typed dictionaries (`apps/web/src/i18n/en.ts`, `fi.ts`) and a `useT()` hook. A Finnish text missing for any English one fails the type-check. Dates and numbers through `Intl`.
- **Questionnaire templates** (NASA-TLX, technology acceptance): their Finnish versions should be published, validated translations, not ours (decision 9).

### Accessibility

- **Automatic checks:** `@axe-core/playwright` runs the WCAG 2.1 A and AA rules on the main student and researcher pages in the end-to-end tests, including the dark task view. Serious and critical findings fail the test.
- **Keyboard only:** an end-to-end test goes through the student flow with the keyboard alone: join, consent, the task (run with Ctrl+Enter), a check-in, a hint, finish. Monaco keeps Tab for indentation; the task view says how to leave the editor (Monaco's "Tab moves focus" switch: Ctrl+M, or Ctrl+Shift+M on a Mac), and the test does it.
- **Fixes** for what the checks find: labels, focus order and visible focus, focus in dialogs, contrast, and live regions so screen readers announce run results and hints.
- **A manual check** with VoiceOver on the student flow, written down.
- **An accessibility statement template.** Finnish public bodies, the university included, publish one for their online services.

## 6. Load test (spec item 5)

- **`pnpm load`** (`scripts/load/`): a Node script that plays 100 students against a running stack for 30 minutes, through the real API and live connection, using the seed script's simulator for realistic timing. The mix is 60 solo students and 20 pairs (pairs are the heaviest: every keystroke goes through the live connection).
  - Each student joins, starts a session, uploads event batches every 5 s, polls for support, answers check-ins and runs code. Pyodide runs in each student's browser, so it adds no server load.
- **Measured:** latency (median, 95th and 99th percentile) and errors per route, the delay from an event to its storage, lost or duplicated events (should be none), and the CPU and memory of the API and MongoDB.
- **Where:** the production stack locally, and on a virtual machine of the size you plan to use (decision 11). The results and the machine go in `docs/scale-test.md`, with the largest class the numbers support.
- CI runs a 2-minute, 10-student version, so the script keeps working.

## 7. Researcher guide and sample notebook (spec item 6)

- **`docs/guide/`:** start here, deploying, setting up a study, running a session (a classroom checklist: browsers, codes, what students see, what to do when something fails), the export and its files, analysis, ethics (pointing to the pack), backups and upgrades, troubleshooting. A few screenshots, taken by a Playwright script from the demo data so they stay current.
- **`docs/guide/analysis.ipynb`:** loads an export, plots one session's timeline (events, check-ins, hints, estimates), joins the questionnaire scores, and compares conditions with Mann–Whitney U and Hedges' g. It shows no p-value below a minimum group size (from the tutor's `ab_report.py`). Its Python packages (pandas, matplotlib, scipy) are in a small uv project next to it.
- **The guide is tested:** a CI job follows the deployment guide's commands on a fresh runner (with Caddy's internal certificates). It creates an admin, runs a short session through HTTPS, backs up, wipes, restores and checks the data is back. Another runs the notebook on an export of the seeded demo.

## 8. Integrations (spec item 7)

- **`docs/integrations.md`** explores each option: what it would take, what it would change for pseudonymity, and how to test it.
  - Linking or embedding from TIM or Moodle.
  - LTI 1.3 launch from Moodle.
  - A Lab Streaming Layer bridge for lab sensors.
  - A server-side runner for other languages, such as C#.
- **Build one** (decision 10). Recommended: **links and embedding from a course platform**, the smallest that serves a course study:
  - a join link that carries the study code (`/join?code=…`);
  - an `EMBED_ORIGINS` setting that lets named platforms, such as `https://tim.jyu.fi`, show study pages in an iframe;
  - participants still return with their personal code, so Tunnelma learns nothing about who they are on the platform;
  - lab studies open in their own tab, since a camera inside an iframe needs the platform's permission.
- **LTI 1.3** would let a student start without a code, but it links platform identities to participants. It needs the data protection officer's view and a Moodle to test against.

## 9. Open-source files (spec item 8)

- `CONTRIBUTING.md`, `CITATION.cff` (Talha Bin Nayyar as the only author), `SECURITY.md`, `CODE_OF_CONDUCT.md` and issue templates, adapted from the study kit.
- `CHANGELOG.md` in the Keep a Changelog format: 0.1.0–0.4.0 for Phases 1–4 (from the progress notes), and 1.0.0 at the end of this phase.
- Versioning: the app follows semantic versioning from 1.0.0. The event schema keeps its own version (minor for new types and optional fields, major for breaking changes), now written down in `CONTRIBUTING.md` and the data dictionary.
- `README.md`: "Getting started" points to the guide, and the finished phases are ticked (decision 12).

## 10. Data model changes (need your approval)

| Collection | Change |
| --- | --- |
| `studies` | Added `language` (`en` or `fi`), fixed once the study opens. |
| `researchers` | Added `active` (a deactivated account cannot log in, and its logins end) and `mustChangePassword` (after an admin sets a one-time password). |

Migration `2026-12-006-language-and-accounts` sets `language: 'en'`, `active: true` and `mustChangePassword: false`, idempotent like the others. No new event types; the export's `study.json` gains the language.

API: `PATCH /studies/:id` takes `language`; `GET /join/:code` returns it; `POST /auth/password` changes your own password; `GET`, `POST` and `PATCH /researchers` for admins. All validated with Zod and in the route list (§3).

## 11. Tests

- **Unit:**
  - the logger never writes tokens, cookies, bodies, codes, ids or addresses;
  - the rate limits;
  - secrets read from files;
  - a Finnish text for every English one;
  - the route list.
- **API:**
  - limits per participant on uploads and the poll;
  - join and login limits do not lock out a class behind one address;
  - headers on pages and API responses;
  - accounts: password change, admin actions and audit entries, a deactivated account logged out;
  - the study language.
- **End-to-end:**
  - accessibility checks on the main pages;
  - the keyboard-only student flow;
  - a Finnish study from joining to finishing;
  - the earlier tests stay as they are.
- **CI jobs:** the deployment guide, from setup to backup and restore; the notebook; the short load test; dependency and licence scans.

## 12. Decisions needed

Recommendations in brackets.

1. **Hosting target.** CSC recommends ePouta for sensitive data and counts personal data among it. ePouta is on the university's network, and access takes an application and some weeks; cPouta is on the internet. Pseudonymous data is still personal data. [The guide targets any Linux server with Docker, with notes for a university server, cPouta and ePouta. Which one a real study uses is for you and the data protection officer. Rahti (Kubernetes) is not covered.]
2. **Images.** [Built on the server from a release tag.] The alternative is publishing them to GitHub's registry from CI, which a private repository makes harder to pull.
3. **HTTPS.** [Caddy, with automatic certificates or the university's.]
4. **Secrets.** [Files on the server, readable by root only, never in git.] Encrypting them in a repository (sops and age) only matters if the team keeps its deployment settings in git.
5. **Backups.** [Nightly, encrypted with age, 14 days kept, restore tested in CI.] Deleted participants stay in backups until those expire, which the privacy notice says.
6. **Accounts.** [Own password change and an admin page.] This goes beyond the spec's list, but without it every colleague's account and password reset needs shell access to the server.
7. **Access per study.** [Keep the three global roles: one deployment per research team.] Per-study members are needed only if several teams share one deployment.
8. **Language.** [Finnish for everything participants see, chosen per study; the dashboard in English.] The alternative is translating the dashboard too: about as many components again.
9. **Finnish questionnaires.** [Only published, validated translations, which you supply; otherwise the templates stay in English.]
10. **The integration to build.** [Links and embedding from TIM or Moodle.] Which platform does the AI-EMOT team actually use? LTI 1.3 is the bigger alternative.
11. **Load-test machine.** [The production stack locally, plus a virtual machine like the planned server, if you can give me one, for example in your CSC project.]
12. **README.** [Point "Getting started" to the guide and tick the finished phases.] You rewrote it by hand, so I will only change those parts.
13. **Version.** [1.0.0 when this phase is merged, tagged after you approve it.]

## 13. Order of work (each step one or more small commits, on branch `phase-5`)

1. Production compose, Caddy, MongoDB passwords, secrets from files, the logger.
2. Backups and restore; the CI job that follows the deployment guide.
3. Security headers on every page, rate limits, the route list, dependency and licence scans.
4. Password change and the admin account page; the threat model and `SECURITY.md`. **Review point A.**
5. The dictionaries, the study language and its migration, the Finnish texts.
6. Accessibility checks, the keyboard-only test and fixes; the accessibility statement.
7. The privacy and ethics pack. **Review point B.**
8. The load test and its results.
9. The researcher guide, screenshots and the notebook, with its CI job.
10. `docs/integrations.md` and the chosen integration.
11. Open-source files, the changelog, the README, the progress notes and the data dictionary. Then stop for your review.

## 14. Risks

1. **Templates are not legal advice.** The Finnish legal wording especially needs the data protection officer's review; my Finnish is not a lawyer's.
2. **Hosting personal data.** If ePouta is needed, access takes weeks; the guide cannot be tested there until then.
3. **One address for a whole class.** University networks can put 100 students behind one address. Limits by address therefore count only failed attempts, and the load test checks a class behind one address.
4. **Load-test numbers depend on the machine.** Results on a laptop say little about a server; decision 11 decides how useful they are.
5. **One API process** (ADR 0013). If the load test shows it cannot serve 100 students, the fix (several processes with sticky routing) is a phase of its own; the results would say where the limit is.
6. **Automatic accessibility checks find only some of the problems.** The keyboard test and the manual screen-reader check cover more, not all.
7. **Integrations need platforms I cannot reach.** Embedding can be tested with a local page in place of TIM; the real check needs someone with access to it.
8. **Size.** Mostly documents and checks rather than new features, but broad; the review points let you stop after part A or B.

**Not in this phase:** the dashboard in Finnish (unless decision 8 says so), LTI 1.3 (unless decision 10 says so), several API processes, single sign-on (HAKA), Rahti, publishing images to a registry, the dark theme outside the task view, and tables in task prompts.
