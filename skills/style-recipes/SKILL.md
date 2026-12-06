---
name: style-recipes
description: Working recipes for 22 visual styles - claymorphism, cybercore, neo-brutalism, scrapbook, surrealism, Y2K aesthetic, pixel art, synthwave, glassmorphism, neumorphism, bento grid, editorial design, Swiss design, minimalism, maximalism, luxury typography, conceptual sketch, ethereal, bohemian, Victorian, cyberpunk, wabi-sabi. Each has traits, tokens, a scoped HTML/CSS demo, checked contrast and the typical cheap-looking mistake. Use when the user names one of these styles or wants a page/component "in the style of …", or asks which style fits a project.
---

# Style recipes

Each style: what it looks like, where it fits and where it hurts, signature traits, tokens (colours, radius, shadow,
fonts), a small working demo (`<section class="st-…">` + CSS scoped to it), contrast numbers and the mistake that
makes AI versions look cheap. **Read only the file with the style you need.**

| Styles | File |
|---|---|
| Claymorphism, Cybercore, Y2K aesthetic, Pixel art, Synthwave, Cyberpunk | [references/digital-retro.md](references/digital-retro.md) |
| Glassmorphism, Neumorphism, Neo-brutalism, Bento grid | [references/surface-layout.md](references/surface-layout.md) |
| Editorial design, Swiss design, Minimalism, Maximalism, Luxury typography | [references/print-type.md](references/print-type.md) |
| Scrapbook, Surrealism, Conceptual sketch, Ethereal, Bohemian, Victorian, Wabi-sabi | [references/artsy-handmade.md](references/artsy-handmade.md) |

For other named styles (riso, terracotta, retro, paper, …) use `design-styles`; for "like Linear / Stripe" use
`brand-looks`; for textures (grain, halftone, paper, felt) use `visual-textures`.

## Using a style

1. **Style serves content.** Pick the style from the audience and content (a bakery is not cyberpunk unless the
   owner wants it), then apply it to real content. Name the choice and the reason in one line.
2. **Take the tokens, not the demo.** Copy the tokens into `:root` variables and build the real components from
   them; the demo only shows the look.
3. **Keep the basics whatever the style:** body text ≥ 16 px with contrast ≥ 4.5:1, visible focus, buttons that look
   like buttons, `prefers-reduced-motion`, a layout that works at 360 px. Glow, blur, textures and odd fonts go on
   headings and decoration, never on body text or form fields.
4. **One style per page.** Mixing two styles reads as a template collage. Maximalism and scrapbook are deliberate
   mixes with a clear reading order, not random ones.
5. **Load fonts properly:** at most 2 families, `font-display: swap`, a fallback stack in the same spirit.

## Picking (by project)

- Product / SaaS / dashboard: Swiss, minimalism, bento grid, editorial (for content-heavy), neo-brutalism (bold
  startup).
- Portfolio / agency: editorial, Swiss, maximalism, surrealism, conceptual sketch, neo-brutalism.
- Fashion, hotel, jewellery: luxury typography, ethereal, minimalism, Victorian (heritage brands).
- Kids, games, playful apps: claymorphism, pixel art, Y2K, scrapbook.
- Music, events, nightlife, tech culture: synthwave, cyberpunk, cybercore, Y2K.
- Craft, food, wellness, interior: wabi-sabi, bohemian, scrapbook, ethereal.
- Avoid for dense data UIs and forms: glassmorphism, neumorphism, maximalism, cybercore.
