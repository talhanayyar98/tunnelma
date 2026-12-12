# ADR 0011: A violet brand gradient and Google Sans

- Status: Accepted; amends [ADR 0006](0006-visual-design.md)
- Date: 2026-12-12

## Context

The home page had to be more inviting and look like a tool, with clearer buttons. Tunnelma studies emotions and will add machine-learning models (Phase 4), and the brand should say so. ADR 0006 set the "Focus indigo" palette on a warm cream background and the system font stack, so that pages fetch nothing from other sites.

## Decision

- **"Aurora violet" palette.** Primary `#6D3FE8` on a cool background `#F8F7FC`. The brand gradient runs from blue `#4F7BFF` through violet `#8B5CF6` to pink `#F0609E` (`--ai-gradient`); it is used for decoration only: the logo, hairlines, icon tiles, highlights. Filled buttons use `--ai-fill`, from indigo to fuchsia, which keeps white text at 4.5:1 or more along its whole length. Amber stays the accent, as a fill with dark text.
- **Google Sans for all text.** Its Latin files (regular and italic, variable weight 400–700) are in `apps/web/src/fonts` with their licence (SIL Open Font License 1.1) and are loaded with `next/font/local`. Pages still fetch nothing from other sites and builds still work offline. Other scripts fall back to the system font; weights above 700 show as 700.
- **Clearer buttons.** Taller buttons (42 px, and 52 px pills for a page's main actions), bolder labels, a violet edge and tint on hover, and a slight lift on the main action. On the public pages "Join a study" is a button in the header.
- **A new mark.** The tunnel stays; its light is now a four-point spark, with a small star beside it, on the brand gradient. The favicon is the same drawing.
- **A moving home page.** Soft light in the brand colours, a dot grid, and code and study icons floating at three depths, all in CSS. They stop when the system asks for reduced motion, and fade or hide on narrow screens so they never cover text.
- **The task view does not change.** Its dark theme keeps its own colours (ADR 0007), so the check-in, the measuring instrument, looks exactly as before.

## Consequences

- No new packages. The two font files add about 74 KB, loaded once and cached.
- Colours that were written out as indigo now use `--primary-rgb`, so a later palette change is one place.
- The home page's floating icons are drawn for the project, like the other icons; there are no third-party logos.
