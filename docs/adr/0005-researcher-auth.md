# ADR 0005: Researcher authentication

- Status: Accepted
- Date: 2026-12-11

## Context

Researchers log in to create studies, watch sessions and export data. The data is pseudonymous research data, so logins must be safe, but the platform should also run on a university server without outside services. Participants never log in: they join with a study code.

## Decision

- **Email and password.** Passwords are hashed with scrypt from Node's built-in crypto (N = 2^16, r = 8, p = 1, 64 MiB per hash) and compared in constant time.
- **Logins are server-side.** A login creates a random 256-bit token. The browser keeps it in an httpOnly, SameSite=Lax cookie (`tunnelma_login`); the database stores only its SHA-256, with an expiry (12 hours by default, `LOGIN_HOURS`). Logging out deletes it.
- **No public sign-up.** An admin creates accounts (`pnpm --filter @tunnelma/api create-researcher`, or the seed script for the demo admin).
- **Roles:** `admin` (everything), `researcher` (studies and exports), `viewer` (read only), checked on every route.
- **Abuse limits:** after 10 failed attempts for one email and address within 15 minutes, further attempts get 429. A wrong password and an unknown email give the same answer.
- **Cross-site requests:** state-changing requests that the browser marks as cross-site (`Sec-Fetch-Site`) are rejected; with the SameSite cookie, other sites cannot act for a logged-in researcher.
- **Participants** get a random token when they join, sent as `Authorization: Bearer`. Only its SHA-256 is stored.

## Consequences

- No dependency on an auth library or an outside identity service.
- `COOKIE_SECURE=true` must be set whenever the site is served over https.
- University single sign-on (OIDC, for example HAKA) can be added later as another way to create a login, without changing roles or sessions.
- The failure counter is in memory, so it resets when the API restarts and is per instance. That is enough for one server; a shared store is needed only when running several API instances.
