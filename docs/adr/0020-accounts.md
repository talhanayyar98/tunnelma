# ADR 0020: Accounts managed by admins

- Status: Accepted
- Date: 2026-12-18

## Context

ADR 0005 has no public sign-up: accounts were made on the command line, with a password the admin then had to pass on, and nobody could change a password or deactivate an account without the database. A project with several researchers, and staff who come and go, needs this in the dashboard, with a trace of who did what. Decision 6 of the Phase 5 plan; the three roles stay (decision 7).

## Decision

- **Researchers change their own password** on their account page, with the current one. It ends their other logins, but not the one they are using. New passwords need at least 12 characters and no other rules: length is what resists guessing. Wrong current passwords count like failed logins.
- **Admins manage accounts** on an Accounts page: make an account, change its role, reset its password, deactivate and reactivate it.
- **One-time passwords.** A new account, and a reset, get a random password that the admin sees once and hands over in person or by phone. Its owner must choose their own before anything else opens: until then the API answers every other route with 403 `password_change_needed`, and the dashboard shows the account page. The command line's random first password works the same way.
- **Deactivating, not deleting.** A deactivated account cannot log in, and its logins end at once; a password reset ends them too. The account stays, so the audit log and studies still name who did what. The existing `disabledAt` records it, so the plan's `active` field was not needed; only `mustChangePassword` was added.
- **Not your own account.** Admins cannot change their own role or deactivate themselves there, so there is always an active admin; another admin can.
- **Every change is in the audit log**, with the account as its target: made, role changed (from and to), password reset, deactivated, reactivated, and password changed by its owner. Passwords never are.

## Consequences

- The first admin still comes from the command line (`create-researcher`); everything after can be done in the dashboard.
- An admin who loses their password needs another admin. A sole admin makes a second admin account with `create-researcher` on the server, and resets the first from it.
- There is still no second factor or single sign-on; university single sign-on can add a way to log in later without changing roles or accounts (ADR 0005).
