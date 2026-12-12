# ADR 0008: Returning participants with a personal code

- Status: Accepted
- Date: 2026-12-11

## Context

From Phase 2 a study has several sessions, often a week apart, and each participant's sessions must be linked. Participants are pseudonymous (principle 4): they never give a name or email, so there is no account to log in to. Students often use shared lab computers, and they lose things written on paper. Researchers who assign conditions themselves need to hand out codes before anyone joins.

## Decision

- **A personal code per participant**, such as `K7MP-4QXT`: eight characters from the join-code alphabet (no 0, 1, I, L or O), about 40 bits. It is made when the participant first joins with the study code, shown once with copy and download buttons, and repeated on every thank-you page.
- **Only its SHA-256 is stored** (`participants.personalCodeHash`), like the participant token. A copy of the database gives no working codes.
- **Coming back:** the participant chooses "I have a personal code" on the join page and types it (`POST /participants/login`). The API gives that browser a new token; a participant can hold one token per browser (`tokenHashes`). If the consent text changed since they agreed, they are asked again.
- **The browser forgets the participant after Finish**, so on a shared computer the next student does not continue as the previous one.
- **Guessing is limited:** 30 unknown codes per address in 15 minutes, then a pause. The limit is high because a class behind one address mistypes now and then.
- **Codes made in advance:** researchers can generate personal codes in bulk on the Participants tab, for test participants (T codes) and for manual assignment, as a CSV and printable slips. They are shown only once. With manual assignment the study code does not work; participants join with the code they were handed.
- **Sessions open in order:** the next session opens when the previous one has ended, and not before its opening date or the minimum gap after the previous one, if the schedule sets them. Test participants skip both. A session that timed out is started again as a new attempt.

## Consequences

- A participant who loses the code cannot be recovered: there is nothing else that identifies them. They can only start again as a new participant, and the export shows them as two. Researchers who hand out printed codes can keep their own list outside Tunnelma.
- Nothing personal is needed to link sessions, so exports stay pseudonymous.
- Login with a code is the only way to continue; there is no "remember me" between sessions. That is deliberate, for shared computers.
- A later single sign-on for students would replace the code, not the participant record.
