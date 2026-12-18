# ADR 0015: Generated hints from a language model

- Status: Accepted
- Date: 2026-12-18

## Context

Phase 4 adds hints written by a language model (BUILD_SPEC §6.4), as a third kind of support next to scripted hints. The spec sets the rules: no full solution may get through, no personal data or reference solution may appear in a prompt, the scripted fallback must work when the model is slow or wrong, and every hint must be in the export with its prompt, reply, model and prompt version. Studies run for months and models are retired, so a study must keep working when its model does not. Ethics notes: [ethics/generated-hints.md](../ethics/generated-hints.md).

## Decision

- **A provider interface with three providers:** Gemini by default, any server with the OpenAI chat completions API (a local model, or an EU-hosted service), and a fake model for tests that only `LLM_FAKE=true` turns on. They call the HTTP APIs with `fetch`, so one stub server tests all of them and no SDK is added.
- **Keys in the API's environment only**, one set per deployment (`.env.example`). They never reach the database, the browser, logs, exports or the audit log. Researchers choose among the configured providers; the dashboard shows only which ones are configured.
- **Settings fixed when the study opens:** provider, pinned model id (default `gemini-3.5-flash-lite`), prompt version, temperature (0.2), reply language, time limit (10 s) and an optional token budget. Only "Pause generated hints" can change later, and the change is audited.
- **Versioned prompts in the repository** (`apps/api/src/services/llm/prompts/`), with a solo and a group variant. A version is added, never edited: a test checks each against its recorded SHA-256, and every request records the version and hash.
- **What the model is sent:** the task, the current code (cut to 8,000 characters), the latest error or failed tests, a neutral reason that does not reveal a check-in answer, and the hints already given on the task. Never ids, codes, colour names, check-in answers, estimates, signals, chat or the reference solution. A test plants a marker in each of those and checks that no prompt contains one.
- **An output check on the server** (`check.ts`, a pure function) rejects empty or long replies, more than three sentences, code blocks, long inline code, Python-looking lines and lines or 6-token runs of the reference solution that the student's code does not already have. A failed reply is asked for once more with the reason.
- **One generation per trigger**, keyed by the hint id, in the background. The hint reaches the browser through the existing support poll (ADR 0009), so the network traffic is the same in every condition.
- **A fixed fallback order:** the task's next scripted hint, then the condition's general hints, then the prompt version's neutral hint. `hint.shown.fallback` records why: `timeout`, `rejected`, `error`, `budget`, `paused`, `not_configured` or `interrupted`.
- **Everything logged:** each request is an `llm.call` event with the prompt as sent, the reply, the check, the model version the provider reported, tokens and latency, in every group member's session. The export adds `hints.csv` and the prompt texts.
- **"Written by AI"** on every generated hint, and the consent screen says what is sent to whom.

## Consequences

- A study keeps giving hints when its model is retired or the provider is down: they fall back, and the usage card shows the fallbacks.
- The output check catches code and copied solution lines, not a solution described in words. The prompt, "Try a hint" and the logged replies are the other defences.
- Student code may contain personal details, such as a name in a comment, and is sent as written. A local model keeps it on the university's servers; with Gemini, Google processes it (question 8 in the ethics notes).
- Gemini through Vertex AI in an EU region needs a Google Cloud project; it can be added as another provider behind the same interface.
- Usage is counted in tokens, not euros, since prices change and differ between contracts.
