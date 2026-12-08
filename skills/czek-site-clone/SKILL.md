---
name: czek-site-clone
description: Copy a live website 1:1 as a design reference with the clone_site tool - offline copy, full-page screenshots, every font/size/color/radius/shadow/spacing value - then rebuild it pixel-close with your own content and verify against the screenshot. Use when the user says "make it like site X", "copy this page", "1:1", "recreate", "same design as".
---

# Clone a site for design (1:1)

`clone_site(url)` opens the page in a hidden Chrome/Edge, runs its JavaScript, scrolls it to load lazy content and writes to `<project>/.czek/clone/<host>/`:

| file | what it is |
|---|---|
| `desktop.png`, `mobile.png` | full-page screenshots (1440 px and 390 px) - the ground truth |
| `design.json` | every font family, size, weight, line-height, color (text/background/border), radius, shadow, spacing value with counts; CSS variables, breakpoints, @font-face, section outline with positions, headings and buttons with their exact styles, image list |
| `offline/index.html` + `offline/assets/` | the rendered page without scripts, styles/fonts/images local - opens from disk and looks like the live page |
| `page.mhtml` | the same page in one file |

## Workflow

1. **Clone.** Call `clone_site` once per page. Do not re-clone to "refresh" unless the URL changes.
2. **Look first.** Open `desktop.png` and `mobile.png` (the `look` tool or agent-browser). Name the sections in order (header, hero, ...), the grid, the rhythm.
3. **Read the numbers.** `design.json`: take colors, type scale, spacing scale, radii, shadows and breakpoints exactly as listed, most frequent first. Fonts: `fontFaces` and the font files in `offline/assets` show what to load; if a font is licensed, use the closest free font and say so.
4. **Read the CSS.** `offline/assets/*.css` holds the real layout rules (grid/flex, max-widths, sticky header, hover states). Copy the structure of the rules you need, not the whole sheet.
5. **Build with your own content.** Use the user's text, images, logo and brand. Rebuild the layout, spacing, type and color system with your own markup; do not paste the other site's HTML or republish its text, photos, logos or illustrations. Trademarks and photos are not yours to copy.
6. **Compare.** Render your page at 1440 px and 390 px (agent-browser, same widths) and compare with the screenshots section by section: heights, gaps, font sizes, colors, breakpoints. Fix the biggest difference first. Repeat until the sections line up.
7. **Finish.** Hover/focus states, reduced motion, accessible contrast (the original is not always accessible; keep the look, fix contrast where it fails).

## Rules

- Only for study and for sites the user owns or has the right to copy. If the user asks to pass a competitor's site off as theirs (same name, logo, text), say no and offer a design inspired by it.
- The clone is a reference, not a deliverable: do not ship `offline/` or `page.mhtml`.
- Login-only or heavily bot-protected pages may return a block page; check the screenshot before trusting the numbers.
- For deeper analysis of how a site works (network calls, bundles, behavior) load the `reverse-engineer-anything` skill.
