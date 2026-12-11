# ADR 0007: A dark "focus" theme for the task view

- Status: Accepted
- Date: 2026-12-11
- Amends: [ADR 0006](0006-visual-design.md), which made every page light

## Context

With ADR 0006 the task view was light: the task, the editor and the output were white cards on the light background. Participants spend most of a session on this page, reading a task, writing code and reading the result. The page should help them concentrate: the code and its output should stand out, the editor should look like the desktop code editors students know, and the check-in should be noticeable and pleasant to answer without pushing towards any answer.

## Decision

- **The task view is dark; the rest of the site stays light.** `apps/web/src/styles/focus.css` gives the existing tokens dark values on a `.theme-focus` element, so components keep using the same tokens. It covers the task view and the pages around it: loading, "open in another tab", errors and finishing. The home, join, consent and thank-you pages and all researcher pages keep the light theme.
- **The editor is framed like a desktop code editor.** It has a file tab, a breadcrumb, a green Run button and a dark Monaco theme on the usual dark code colours. A minimap appears where there is room. A status bar shows whether Python is ready and where the cursor is. Below the editor, a panel shows the test results beside a terminal with the program's output. Code completion stays off.
- **Three layers, told apart by brightness.** The editor is the darkest panel, the task brief a lighter, neutral slate, and the check-in the lightest thing on the page, in indigo and violet with a glow, so it stands out over the panels behind it.
- **The task brief** shows the step count, the difficulty and a large title, and styles the description's code, lists, tables and quotes. "Previous task" is an outline button and "Next task" a filled one. "Next task" stands out a little more once the task on screen is solved.
- **Task steps.** A solved task's circle is filled green and keeps its number, with a small tick. The current task is filled in the brand gradient.
- **The check-in** has a gradient edge in indigo, violet and pink, which goes round once as the card appears and then stays still. Its options get a turning gradient border on hover and on keyboard focus, and the chosen option is filled. Every option looks and moves the same way and all appear together, so the look favours no answer.
- **The check-in's 1–9 sliders** show their two ends under the track ("Unpleasant" and "Pleasant", "Calm" and "Excited") and a mark for each of the nine steps. Once set, the track fills up to the chosen step; until then the slider is dim and counts as unanswered. Their accessible names, the prompt, the answers and their order, and the 700 ms guard are unchanged.

## Consequences

- The site has two looks, and the change happens on entering and leaving the task view. The thank-you page is light again, which marks the end of the session.
- A slider clicked at its starting point (5) now counts as an answer; before, only a change of value counted. Data recorded before and after this change can differ slightly in how often a slider is left empty. The data dictionary describes when the values are empty.
- Prompts that use Markdown tables still show them as plain text: the Markdown renderer has no table support yet (`remark-gfm` would add it). Of the current tasks this affects `py-conditionals`.
