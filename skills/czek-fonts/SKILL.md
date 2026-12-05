---
name: czek-fonts
description: Picks web fonts that look designed, not AI-made, and really contain Czech letters. Use whenever a page, app or game needs a typeface, font pairing or type scale.
---

# Fonts

Models reach for Inter, Poppins, Playfair or Space Grotesk, and for display fonts without ě č ř ů. Do not choose from memory: run the picker.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/pick.mjs" "kavárna s vlastní pražírnou"   # describe the site: what it is + mood
node "${CLAUDE_SKILL_DIR}/scripts/pick.mjs" check "Fredoka" "Inter"          # is a font the user or you want usable?
node "${CLAUDE_SKILL_DIR}/scripts/pick.mjs" list                             # all 26 pairs
```

It prints one recommended pair with a ready `<link>` and CSS (sizes, tracking and line height tuned for that font), plus two alternatives. Paste it in and keep those values: a condensed display face needs a bigger size than a wide one.

## Rules

- A brand font the user already has wins over the picker. Existing project fonts stay unless the user wants a redesign.
- Two families at most. The display face is for h1-h3 and short big text; everything else uses the body face.
- Hierarchy comes from size and weight, not from more fonts: at least 1.25x between heading levels.
- Load only the weights you use; a weight you did not load is faked by the browser and looks smeared.
- Prices, times and tables: `font-variant-numeric: tabular-nums`.
- Czech text: `<html lang="cs">`, quotes „ “, and a non-breaking space after one-letter prepositions (k, s, v, z, o, u, a, i) in headings.
- Line height of big headings must leave room for háčky and kroužky: never below the value the picker gives.
- Offline or school network: download the woff2 files into the project and use `@font-face`, the pair stays the same.
