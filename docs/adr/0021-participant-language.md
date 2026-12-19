# ADR 0021: The language participants see

- Status: Accepted
- Date: 2026-12-19

## Context

Tunnelma's first studies run at a Finnish university, with students who may prefer Finnish. Until now everything was in English. Decision 8 of the Phase 5 plan: Finnish for everything participants see, chosen per study, with the dashboard staying in English. Wording also changes the measurement: a check-in, a hint or a consent text in another language is a different instrument, so every participant in a study must see the same wording.

## Decision

- **A study chooses one language**, `en` or `fi`, in `study.language`. The researcher picks it when making the study and can change it until the study first opens; after that the API answers 409 `language_locked`. Studies from before this get `en` (migration `2026-12-007-study-language`).
- **Everything participants see follows it:** joining from the consent page on, the sessions list, the camera check, the task view, check-ins, hints, collaboration prompts, chat, questionnaires' built-in parts, "What's being recorded", withdrawal, the thank-you page and error messages.
- **Before a study is known** (the join page, and the pages of a browser that has forgotten its participant), the browser's first preferred language decides: Finnish if it is Finnish, else English.
- **No library.** The web app's words are in typed dictionaries, `apps/web/src/i18n/en.ts` and `fi.ts`, and components take them with `useT()`. The Finnish dictionary has the English one's type, so a missing or extra Finnish text fails the type-check; a unit test also checks the two have the same keys and no empty texts. Dates, times and numbers go through `Intl` with the dictionary's locale. A provider sets `<html lang>`, and pages set their tab titles in the language.
- **The browser keeps the language** with the participant (local storage) and with the thank-you record (session storage), so pages that do not ask the server still use it; the withdrawn page gets it in its address (`?lang=fi`).
- **Texts the server words for participants** are written in the study's language and logged as shown: why a hint, check-in or collaboration prompt appeared, and prompt texts. A study's data then has one language. Member colours stay English in the data (`Violet`) and are named in the page's language (`Violetti`).
- **API errors** are worded by their code from the dictionary. For codes it does not know, English pages show the server's message and Finnish pages a general one. Questionnaire answer problems carry a code for the same reason.
- **Texts researchers write stay as written**: consent, tasks, check-in answers, questionnaires. New studies start with the consent text and check-in wording in the chosen language, and changing the language before opening also changes those that are still the templates. Generated hints start in the study's language; the researcher can choose another.
- **Questionnaire templates stay English** unless validated Finnish translations are supplied (decision 9): translating a validated instrument ourselves would make it a different one.
- **Researchers' pages stay in English.** The landing page stays English too: participants arrive with a link or a code.

## Consequences

- Adding a third language is a dictionary, its texts in `packages/shared`, and the value in `STUDY_LANGUAGES`.
- A study's language cannot be changed once data exists, so data from one study is never in two languages.
- Monaco's own menus and messages (the command palette, the find box) stay English: translating them would mean loading Monaco's language packs. Students rarely meet them.
- The Finnish texts are ours, built on the study kit's wording. A native speaker should read them, with the study's own texts, before an ethics review does.
