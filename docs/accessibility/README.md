# Accessibility

How Tunnelma meets WCAG 2.1 level AA, how that is checked, and what is still open. For whoever answers for accessibility where Tunnelma is used, and for contributors. Reviewed 2026-12-19 for version 1.0.0.

WCAG 2.1 AA is the level the EU Web Accessibility Directive sets for public bodies' websites and services; in Finland the Act on the Provision of Digital Services (306/2019) puts it into law, and universities are among the bodies it covers. A university that runs Tunnelma publishes an accessibility statement for it: [statement.md](statement.md) is a template, in Finnish in [statement.fi.md](statement.fi.md).

## What is checked on every change

Both run with the other end-to-end tests (`pnpm test:e2e`), locally and in CI.

| Check | What it covers | Fails on |
| --- | --- | --- |
| **axe** (`apps/web/e2e/accessibility.spec.ts`, through `@axe-core/playwright`) | The WCAG 2.1 A and AA rules on every page a participant goes through: the landing page, joining, consent, the personal code, the sessions page, a questionnaire, the task view (with the test results, a check-in, a hint, "What's being recorded" and the finish dialog open) and the thank-you page. On the researcher's side: login, the studies list, every tab of a study, a session and a group timeline, tasks, the task editor, task sets, accounts and the activity log. | Serious and critical findings. Moderate and minor ones are listed with the test's results. |
| **Keyboard only** (`apps/web/e2e/keyboard.spec.ts`) | A student from the join page to the thank-you page with Tab, Shift+Tab, Enter, Space, the arrow keys and the editor's shortcuts, never the mouse: the questionnaire, running code with Ctrl+Enter, leaving the editor with Ctrl+M, answering a check-in, rating a hint, the finish dialog. It also checks what the live region reads out. | Any control the keyboard cannot reach or use. |

Automatic checks find only some problems: contrast, names, roles and structure, not whether the page makes sense when heard. The manual check below covers more.

## How the participant pages work for keyboard and screen reader users

- **Every control is reachable with Tab** and shows a focus ring.
- **The code editor** (Monaco) keeps Tab for indenting, as code editors do. **Ctrl+M** (Ctrl+Shift+M on a Mac, Monaco's own keys) switches Tab to moving the focus out of the editor, and back. The task view shows the keys beside the run shortcut, the editor's accessible name says them, the status bar shows "Tab moves focus" while it is on, and the switch is read out. **Ctrl+Enter** (Cmd+Enter on a Mac) runs the code.
- **Dialogs** use the native `<dialog>` element: the focus stays inside while it is open, Esc closes it, and the focus goes back to where it was.
- **Check-ins never take the focus** from the editor, so a student is not interrupted mid-word. The card is at the end of the page: with Tab moving focus, Tab from the editor reaches it. Its buttons start working 0.7 s after it appears, so a click meant for the editor is not taken as an answer.
- **Panels that scroll on their own** (the test results, the terminal, and the event lists on researchers' session pages) are named regions that take the focus, so the arrow keys scroll them.
- **A live region reads out** what appears away from the focus, in the study's language: how many tests passed (or that the code raised an error), each new hint with its text, each collaboration prompt and check-in, and the Tab switch. It is polite: it waits until the screen reader has finished what it is reading. Group chat is a live log of its own.
- **Structure:** a banner, the task navigation, the task brief as an article, the code as a region, the check-in as a region; headings on every page; questionnaire items are fieldsets whose legend is the question, and required ones say "(required)".
- **Language:** `<html lang>` follows the study's language, so screen readers pick the right voice for Finnish studies.
- **Motion:** animations stop when the system asks for reduced motion.

## Found and fixed in Phase 5

| Problem | Where | Fix |
| --- | --- | --- |
| Faint text at 4.46:1, under the 4.5:1 minimum | Footers, table headers, breadcrumbs, step labels: most pages | The light theme's subtle grey is darker (`#5c6b80`, at least 4.56:1 on every light surface). |
| Dim text at 4.1:1 and line numbers at 2.5:1 | The task view, the task editor | Lifted to `#7d88a5` (at least 4.76:1 on every dark surface). |
| Test results, the terminal and the event lists scrolled, but the keyboard could not reach them | Task view, session and group pages | Named regions with `tabindex="0"`. |
| Required questionnaire items were heard as "How ready do you feel?required" | Questionnaires | The star is hidden from screen readers, which hear "(required)". |
| Nothing told screen reader users that a run finished, or that a hint or check-in appeared; the check-in card was a live region inserted whole, which screen readers skip | Task view | The live region above. |
| Tab could not leave the code editor: Monaco's switch for it was not loaded | Task view, the task preview | Ctrl+M, as above. |
| Monaco calls its input an "editor" in English, which screen readers say in place of the role | Task view in Finnish studies | Said in the study's language ("editori"). |

The participant pages' accessibility tree was also read through, as Playwright's ARIA snapshot gives it (the roles, names and text a screen reader works from), on 2026-12-19. The two naming problems in the table came from that; the rest read sensibly.

## Manual check with a screen reader

**Status: not yet done.** The automatic checks and the accessibility tree review above do not replace a person using a screen reader. Do this check before the first study with real participants, and again after large changes to the participant pages, and record it in the table below.

Use VoiceOver with Safari on a Mac (Cmd+F5 turns it on), or NVDA with Firefox or Chrome on Windows. Join the demo study (code `TRYME2`) or a study of your own, and go through it without looking at the screen where you can:

1. **Join page:** the code field is announced with its label; a wrong code is read out.
2. **Consent page:** the headings can be listed and reached (VO+U on a Mac, H in NVDA); the checkbox and the join button are announced; the "In short" box is found.
3. **Personal code:** the code is read so that it can be written down; the checkbox and Continue work.
4. **A questionnaire:** each item is announced as a group with its question; the scale points and their end labels are read; a missing answer is announced and can be found.
5. **The task view:**
   - the task text can be read, and the task list in the header tells which tasks are solved;
   - entering the editor announces its name and the Ctrl+M instruction; typing and reading back lines works;
   - Ctrl+Enter runs the code and the result is read out;
   - after Ctrl+M, Tab leaves the editor and the switch is read out; the test results and terminal can be reached and read;
   - a check-in is read out when it appears, can be reached and answered;
   - a hint is read out with its text, and can be rated and closed;
   - "What's being recorded" opens, can be read and closes;
   - Finish opens the dialog, and the focus is in it.
6. **The thank-you page:** the participant code and the next steps are read.
7. **A Finnish study:** the same, with the screen reader's Finnish voice. Check that the voice switches to Finnish by itself.

| Date | Who | Screen reader and browser | Study language | Result and problems found |
| ---- | --- | ------------------------- | -------------- | ------------------------- |
|      |     |                           |                |                           |

## Known limitations

- **No manual screen reader check yet** (above).
- **The code editor:** code editors are harder to use with a screen reader than plain text fields. Tunnelma loads none of Monaco's menus (no find box, command palette or context menu), and the one word Monaco itself puts in the page, the role description "editor", is said in the study's language.
- **Group work:** the other members' cursors and selections are shown on screen only, and their typing is not read out, which would drown everything else. Chat messages and task changes are announced.
- **Lab studies:** the camera check says in text whether a face is found; webcam features are optional for each participant, who can go on without the camera.
- **The researcher dashboard** is in English only. The session timeline is a chart; the event table under it gives the same events as text.
- **Not covered by the automatic checks:** the waiting room and chat of group work, and the camera check of lab studies. Their controls are labelled, but no test goes through them with axe.
