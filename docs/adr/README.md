# Architecture decision records

One short record per major decision: the context, what was decided and what follows from it. A record is not edited once accepted; a later record replaces it and both link to each other.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-monorepo-and-tooling.md) | Monorepo and tooling | Accepted |
| [0002](0002-same-origin-api.md) | The browser reaches the API through the web server | Accepted, WebSockets settled by 0013 |
| [0003](0003-containers.md) | Docker images and compose stack | Accepted |
| [0004](0004-licence-and-authorship.md) | MIT licence and a single author | Accepted |
| [0005](0005-researcher-auth.md) | Researcher authentication | Accepted, accounts extended by 0020 |
| [0006](0006-visual-design.md) | Visual design: light theme, plain CSS, confirmations | Accepted, amended by 0007 and 0011 |
| [0007](0007-dark-task-view.md) | A dark "focus" theme for the task view | Accepted |
| [0008](0008-returning-participants.md) | Returning participants with a personal code | Accepted |
| [0009](0009-support-engine.md) | The support engine and how hints reach the browser | Accepted |
| [0010](0010-tasks-in-the-database.md) | Tasks in the database, with fixed versions | Accepted |
| [0011](0011-violet-brand-and-google-sans.md) | A violet brand gradient and Google Sans | Accepted |
| [0012](0012-readable-links.md) | Readable links for studies, task sets and sessions | Accepted |
| [0013](0013-live-connection.md) | A live connection for group sessions | Accepted |
| [0014](0014-groups-and-attribution.md) | Groups, and whose work each event records | Accepted |
| [0015](0015-generated-hints.md) | Generated hints from a language model | Accepted |
| [0016](0016-state-estimation.md) | State estimation and the ML service | Accepted |
| [0017](0017-webcam-and-mouse-features.md) | Webcam and mouse features in lab studies | Accepted |
| [0018](0018-deployment.md) | Deploying on one server with Docker | Accepted |
| [0019](0019-security-baseline.md) | Security headers, rate limits, the route list and dependency scans | Accepted |
| [0020](0020-accounts.md) | Accounts managed by admins | Accepted |
| [0021](0021-participant-language.md) | The language participants see | Accepted |
| [0022](0022-embedding.md) | Participant pages in a course platform's frame | Accepted |

Template: copy an existing record, keep the headings (Context, Decision, Consequences) and give it the next number.
