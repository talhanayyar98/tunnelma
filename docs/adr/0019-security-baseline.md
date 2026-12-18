# ADR 0019: Security headers, rate limits, the route list and dependency scans

- Status: Accepted
- Date: 2026-12-18

## Context

Before Phase 5 only study pages had a content security policy, only logins and personal codes had limits, and nothing checked dependencies or which role each route allows. A real course puts Tunnelma on the internet with a hundred students behind one university address, and researchers who need to show their IT and data protection officers how it is protected.

## Decision

- **Headers on every page**, from `next.config.ts`: the content security policy the study pages had (only Tunnelma's own origin, `frame-ancestors 'none'`), `Referrer-Policy: no-referrer`, `nosniff`, and a `Permissions-Policy` that allows the camera for Tunnelma only and the microphone, location and screen for nobody. The camera is allowed on every page, not only study pages: Next changes pages without loading a new document, so a participant who opened `/join` keeps that page's policy. API answers send `no-store` and `nosniff`.
- **Rate limits in memory**, all in `apps/api/src/limits.ts` with what they count, per whom and why. There is one API process (ADR 0013), so no shared store is needed. Uploads and the support poll are limited per participant, exports and trying a hint per researcher, live messages per connection. Where nobody is logged in (joining, logging in) only failures count, per address and email for logins, so a class behind one address gets in. Over a limit: 429 with `Retry-After`, which the browser's event queue waits for.
- **A route list** (`apps/api/src/route-list.ts`) names every route, who may call it and its limit. A test fails when the API serves a route the list lacks or the other way round, and checks each line against the API. `pnpm routes` copies it into the threat model, and the test fails when that copy is out of date.
- **Dependency scans** on every push and every Monday: `pnpm audit --prod`, `pip-audit` on what the ML service ships, and a licence check that allows only permissive licences in shipped code, with named exceptions (Pyodide, MPL-2.0; Next's libvips, LGPL-3.0; both unmodified), and no GPL or AGPL anywhere. A vulnerable package that a dependency pins is overridden from the catalog until the dependency moves on.
- **A threat model** in `docs/security/threat-model.md` and `SECURITY.md` for reports.

## Consequences

- A new route cannot be added without deciding its access and limit, and the threat model shows the change.
- Limits reset when the API restarts and do not stop a distributed attack; that is the network's job.
- A new advisory can turn CI red without a change here; the weekly run shows it even when nobody pushes.
- Any page could ask for the camera; only the lab study code does, after consent.
