# ADR 0022: Participant pages in a course platform's frame

- Status: Accepted
- Date: 2026-12-20

## Context

Decision 10 of the Phase 5 plan: build links and embedding from a course platform (TIM or Moodle), and explore LTI 1.3 without building it ([integrations.md](../integrations.md)). Students in a course study should get from the course page to the study without typing a code, and some platforms show external pages inside their own, in a frame. Until now every page told browsers that no site may frame it (`frame-ancestors 'none'`, [ADR 0019](0019-security-baseline.md)), which protects against clickjacking: another site showing Tunnelma under a disguise and getting clicks on it.

## Decision

- **The link is the join link that exists**, `/join/<code>`, on the Setup tab. No new route.
- **`EMBED_ORIGINS`** names the course platforms that may frame participant pages, separated by commas; empty by default, so nothing changes unless a team sets it. Participant pages (`/join`, `/join/…` and `/study/…`) then send `frame-ancestors` with those origins; every other page, including the whole researcher dashboard, keeps `'none'`.
- **The setting is checked strictly.** Each entry must be an `https` origin without a path or a wildcard (`http` only on this computer, for tests); anything else stops the build, so a typo cannot quietly allow nothing or everything.
- **It is fixed when the web app is built**, like the rest of the page headers and `API_INTERNAL_URL`: a Docker build argument, so changing it takes `up -d --build`.
- **Lab studies with webcam or mouse signals open in their own tab** when they find themselves in a frame: the consent page shows a link that opens the study in a new tab instead of the form. A participant who comes back with their personal code inside the frame gets the same link when their session starts: the frame sends what it logged and records nothing more, so only the new tab writes to the session. A camera inside a frame needs the platform's permission, which Tunnelma cannot give, and the mouse is seen only inside the frame.
- **Nothing about identity crosses.** The platform tells Tunnelma nothing about the student and Tunnelma tells the platform nothing; participants still join with the study code in the link and return with their personal code.

## Consequences

- A listed platform is trusted not to disguise the study, for example to get a student to press Withdraw. Only platforms the university runs belong on the list, and researcher pages can never be framed.
- Browsers keep a framed page's storage apart from the same site opened on its own, so a student who joined inside the platform is remembered only there; their personal code works in both.
- LTI 1.3, which would let a student start without a code, is not built: it would link platform accounts to participants, which needs the data protection officer's view first.
- Tested by unit tests of the setting and end-to-end tests with a stand-in course page served from an allowed origin.
