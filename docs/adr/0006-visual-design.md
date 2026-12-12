# ADR 0006: Visual design

- Status: Accepted; amended by [ADR 0007](0007-dark-task-view.md), which makes the task view dark, and [ADR 0011](0011-violet-brand-and-google-sans.md), which changes the palette and the font
- Date: 2026-12-11

## Context

The Phase 1 pages worked but looked bare, and they followed the system's dark mode, so on many machines they were mostly black. Before Phase 2 the interface was to become friendlier: a brand, a clear header that shows who is logged in, steppers, alerts, confirmation before things that can't be undone, and some motion. The palette is "Focus indigo": primary `#4F46E5`, accent `#F59E0B`, text `#0F172A`, background `#FFF7ED`.

Tunnelma is also a measurement tool for emotions. What the interface does while a participant works can change what they feel and report.

## Decision

- **Light theme only.** The palette and every derived colour, radius, shadow and timing are CSS custom properties in `apps/web/src/styles/tokens.css`. Amber is used as a fill with dark text, never as text on the light background, where it is too faint to read.
- **Plain CSS, no UI library.** Five stylesheets (tokens, base, shared parts, participant pages, researcher pages), imported once in the root layout. Animations are CSS only, and all of them stop when the system asks for reduced motion.
- **Platform features over packages.** Modals use the native `<dialog>` element with `showModal()`, which traps the focus and makes the page behind inert. The account menu uses the Popover API. Selected cards use `:has()`. All three are supported by current Chrome, Edge, Firefox and Safari.
- **Own icons, system fonts.** The icons and the logo (a tunnel with a warm light; "tunnelma" is Finnish for mood or atmosphere) are drawn for the project as inline SVG. Text uses the system font stack, so pages fetch nothing from other sites and builds work offline.
- **Confirmation before what can't be undone.** Finishing a session; logging out; a new join code; opening a study, which fixes its mode; closing a study; throwing away unsaved edits. While a participant's session runs, and while a study has unsaved edits, closing or reloading the tab asks the browser's own question.
- **The instrument stays neutral.** The check-in card keeps its wording, answers, order, 1–9 sliders and 700 ms guard; only its look changed. There are no emoji faces and no celebration while a participant works: feedback during the tasks is the test result, as before. The confetti is on the thank-you page, after the session has ended.

## Consequences

- No new dependencies. A dark theme can be added later by giving the tokens a second set of values.
- The leave-page question uses the browser's wording and appears only after the person has interacted with the page. Moving to another page inside the app is not asked about.
- While a dialog is open in the task view, a check-in card that appears is inert until the dialog closes, and expires as usual if that takes longer than the study's expiry time.
- Pages are wider than before and the task view puts the task and the code in separate cards; on narrow screens they stack.
