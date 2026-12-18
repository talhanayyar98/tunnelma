# Generated hints: what is sent to a language model

> **Status: to be confirmed with the university's data protection officer.** This note records how Tunnelma is built. It is not legal advice and does not replace an ethics review or a data protection impact assessment.

In a condition with generated hints, a language model writes the hint when a support rule fires ([ADR 0015](../adr/0015-generated-hints.md)). The model runs at a provider: Google, for Gemini, or whatever server is configured as the OpenAI-compatible provider, such as a local model at the university.

## What the model is sent, and what it is not

| Sent | Never sent |
| --- | --- |
| The task's title and description | Participant, session, study or group ids, codes and colour names |
| The student's current code (in a group, the shared code), cut to 8,000 characters | Check-in answers, state estimates and webcam or mouse features |
| The latest Python error, or up to three failed tests with the messages the student sees | The reference solution and the hidden test code |
| Why the hint is given, in neutral words that do not reveal a check-in answer | Chat messages |
| Whether it is one student or a group, and the reply language |  |
| The hints already given on this task |  |

A test fills a session with marker strings (every id, code, colour name, check-in answer, estimate, chat message and the reference solution) and checks that none appears in a prompt.

**Students can write personal details into their code**, such as their name in a comment. Tunnelma sends the code as written: it cannot tell a name from a variable. The consent screen says what is sent.

## What participants are told

- The consent screen, in studies with generated hints, and "What's being recorded" during the session: "To write hints, the task, your code and your last error are sent to <provider>. Nothing that identifies you is sent." The Setup tab offers the same paragraph for the consent text.
- Every generated hint says "Written by AI", and "Why am I seeing this?" gives the rule that fired.

## What is kept

- Each request to the model is an `llm.call` event with the prompt as sent and the reply, in the participant's session (in a group, in every member's). The export has them, and `hints.csv` has every hint given with its prompt, reply, model and prompt version.
- Withdrawal and retention delete these events and the generated hints with the rest of the participant's data. The daily usage counts per study (requests, fallbacks, tokens) hold no participant data and are kept.
- Keys stay in the server's environment. They never reach the database, the browser, logs or exports.

## Risks and what limits them

- **The provider sees the code.** Google's Gemini API terms have allowed prompts from unpaid use to improve Google's products, with human review, with an exception for users in the EEA. Check the current terms before a study, and use a paid key either way. A local model through the OpenAI-compatible provider keeps the code on the university's servers.
- **A hint could give the solution away.** The output check on the server rejects code, Python-looking lines and copied lines of the reference solution, and the hint falls back to a scripted one. It cannot catch a solution described in words: researchers review hints with "Try a hint" before a study and in the export after it.
- **Students can write instructions into their code** (prompt injection). The model has no solution to give away and the output check still applies, but a hint could go off-topic.
- **Models are retired or fail.** A study pins its model; if the model stops answering, hints fall back to scripted ones and the usage card shows it. Generated hints can be paused in an open study, and the pause is audited.
- **Not an inference about the student.** A generated hint is written from the task, the code and the error; the model is not asked about the student's state. When the `estimated_state` rule triggers a hint, the reason the model gets is "the student may be stuck", the same as for a check-in.

## Question for the data protection officer

Question 8 in [biometrics.md](biometrics.md): may the task text and a student's code be sent to an LLM provider outside the university (Google, for Gemini) when the consent text says so, a paid key is used and nothing identifying is sent?
