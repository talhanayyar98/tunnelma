# ADR 0004: MIT licence and a single author

- Status: Accepted
- Date: 2026-12-11

## Context

Tunnelma reuses code from two earlier projects (see `docs/REUSE_PLAN.md`): a study kit under Apache-2.0 and a tutor with no licence file. Git history shows that Talha Bin Nayyar wrote both.

## Decision

- Tunnelma is MIT-licensed. Code taken from the study kit is relicensed under MIT by its author.
- Talha Bin Nayyar is the only name in every author list (`package.json`, `LICENSE`, citation file, docs). No AI assistant or tool is mentioned or credited anywhere: not in commit messages or trailers, files, comments or docs.
- Third-party assets keep their own licences. MediaPipe and its model ship with their Apache-2.0 notice.

## Consequences

- Every new package's `package.json` carries `"license": "MIT"` and the same author.
- Copying code from anyone else's project needs a licence check first.
