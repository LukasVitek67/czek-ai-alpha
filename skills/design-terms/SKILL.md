---
name: design-terms
description: 20 design terms explained in plain words and turned into working CSS/JS - kerning, tracking, leading, x-height, line length, widow, tabular numbers, optical centre, OKLCH, layout shift, touch target, safe area, affordance, combobox, optimistic update, progressive disclosure, origin-aware animation, stagger, interruptible animation, shared element transition. Use when the user uses or asks about one of these terms ("what is kerning", "fix the widows", "make it origin-aware", "add an optimistic update"), or when reviewing typography, interaction or motion details.
---

# Design terms

Each term has: what it is (plain words), why it matters, how to do it with numbers and working code, how to check
it. **Read only the file with the term you need.**

| Terms | File |
|---|---|
| Kerning, tracking, leading, x-height, line length, widow, tabular numbers, optical centre, OKLCH, layout shift | [references/type-color.md](references/type-color.md) |
| Touch target, safe area, affordance, combobox, optimistic update, progressive disclosure | [references/interaction.md](references/interaction.md) |
| Origin-aware animation, stagger, interruptible animation, shared element transition | [references/motion.md](references/motion.md) |

## Quick numbers (no file needed)

- Body text: 16–18 px, `line-height` 1.4–1.6, line length 45–75 characters (`max-width: 65ch`), no tracking.
- Headings: `line-height` 1.05–1.25, tracking −0.01 to −0.03em; ALL-CAPS labels +0.04 to +0.1em.
- Numbers that change or line up: `font-variant-numeric: tabular-nums`.
- Headings `text-wrap: balance`, paragraphs `text-wrap: pretty` (widows).
- Touch targets ≥ 44×44 px (WCAG 2.2 AA minimum 24×24), 8 px apart.
- Layout shift: CLS < 0.1; images and embeds get `width`/`height` or `aspect-ratio`.
- Popovers scale from 0.95–0.97 at the trigger side (`transform-origin`), 150–200 ms ease-out.
- Stagger 20–50 ms per item, total ≤ 300 ms. Transitions (interruptible) over keyframes for UI state.
- Everything that moves has a `prefers-reduced-motion` fallback.

## When a user describes instead of naming

"letters too far apart in the logo" → kerning; "headline looks loose" → tracking; "lines too close" → leading;
"text too wide to read" → line length; "one word alone on the last line" → widow; "numbers jump in the timer" →
tabular numbers; "icon looks off-centre" → optical centre; "palette looks uneven" → OKLCH; "page jumps while
loading" → layout shift; "hard to tap on phone" → touch target; "content under the notch" → safe area; "people
don't see it's clickable" → affordance; "search with suggestions" → combobox; "like button feels slow" → optimistic
update; "settings page overwhelming" → progressive disclosure; "menu pops from nowhere" → origin-aware animation;
"list appears all at once" → stagger; "animation can't be cancelled" → interruptible animation; "photo flies into
the detail page" → shared element transition.
