---
name: slop-fixes
description: 20 concrete fixes that turn a generic AI-looking website into a designed one - replace the default font, kill the purple gradient, merge nav links, remove extra containers, blend images into the page, drop fake badges, cut decorative icons, use one accent colour, pick one primary action, name the offer, use solid text colours, simplify type styles, align related elements, hide internal labels, make copy specific, replace vanity metrics, group related content, show evidence, show details on demand, pick a distinctive name. Use when the user says a page "looks AI-generated", "generic", "like a template", asks to de-slop or polish a landing page, or before handing in any marketing page.
---

# Slop fixes

Twenty edits, each with the tell (what you see), the fix and how to check it. Use it two ways:

- **Audit:** go through the list on the existing page, write down every tell you find as `file:line → tell → fix`,
  then apply the fixes, biggest visual impact first (1, 2, 4, 8, 9, 11, 12).
- **Build:** read the list before you write a new page and do not create the tells in the first place.

Never remove real content or the author's wording to satisfy the list: fix the presentation, keep the substance.
If a fix needs facts you do not have (real numbers, testimonials, product name), ask for them or leave a clearly
marked placeholder (`[real customer quote]`). Never invent them.

## Visual

**1. Replace the default font.**
Tell: Inter / system-ui / Poppins everywhere, one weight, nothing to remember. Fix: one characterful display face for
headings + one readable text face (or one family with real weight contrast), loaded with `font-display: swap` and a
size-adjusted fallback. Check: headline and body are visibly different in weight or family; 2 families max.

**2. Kill the purple gradient.**
Tell: purple → blue or pink → orange gradient on the hero, buttons or text (`background-clip: text`). Fix: a flat
brand colour or a photo; if a gradient stays, it is subtle (same hue, ±8% lightness) and has a reason.
```css
/* before */ .hero { background: linear-gradient(135deg, #7c3aed, #2563eb); }
/* after  */ .hero { background: #f4f1ea; color: #1d1b16; }
```
Check: `grep -n "linear-gradient\|background-clip: text"` returns only intentional uses.

**4. Remove extra containers.**
Tell: card inside card inside section with its own background; every block has border + shadow + radius. Fix: use
whitespace and alignment for grouping; a box only when content is a separate object (a product, a message, a
dialog). Check: at most one level of bordered container on any spot of the page.

**5. Blend images into the page.**
Tell: stock photos in rounded cards with drop shadows, floating on white; screenshots with a different background
than the page. Fix: full-bleed or edge-aligned images, the page background continues into the image (crop or
`object-fit: cover`), consistent treatment for all images (same radius or none, same aspect ratio).
```css
.media { aspect-ratio: 4 / 3; width: 100%; object-fit: cover; border-radius: 0; box-shadow: none; }
```

**7. Cut decorative icons.**
Tell: an icon in a coloured rounded square before every heading, feature and list item. Fix: delete icons that
repeat the text; keep icons only where they are faster to scan than words (navigation, status, file types). Check:
covering an icon loses no information → it goes.

**8. Use one accent colour.**
Tell: four "brand" colours, every section a different tint. Fix: neutrals + one accent, used for the primary action,
links and one highlight; state colours (error, success) only for states.
```css
:root { --bg: #fbfaf7; --text: #1b1a17; --muted: #5d5a52; --line: #e4e0d6; --accent: #b4441f; }
```
Check: count distinct non-neutral colours in the CSS: 1 accent + state colours.

**11. Use solid text colours.**
Tell: grey text at 40–60% opacity, gradient text, text on busy images. Fix: solid colours with contrast ≥ 4.5:1 for
body text, ≥ 3:1 for large headings; muted text is a solid darker grey (`#5d5a52`, not `rgb(0 0 0 / .45)`).
Check: DevTools contrast picker on body, muted and button text.

**12. Simplify type styles.**
Tell: 9 font sizes, 5 weights, letter-spacing on everything, random italics. Fix: a scale of 4–5 sizes
(e.g. 14 / 16 / 20 / 28 / 44 px), 2–3 weights, hierarchy through size + weight + space.
Check: `grep -o "font-size:[^;]*" | sort -u` gives ≤ 6 values.

**13. Align related elements.**
Tell: centred headings above left-aligned text, buttons not lined up with the text above, uneven gaps. Fix: one
alignment per block (left by default), a shared left edge, a spacing scale (4/8/12/16/24/32/48/64) and equal gaps
between equal things. Check: overlay a grid (DevTools → Layout) and look at the left edges.

## Structure

**3. Merge nav links.**
Tell: 7–9 top links (Features, Solutions, Product, Platform, Resources, Pricing, About, Blog, Contact). Fix: 3–5 links
that match what visitors look for; merge overlaps (Features + Product + Platform → Product); the rest goes to the
footer. One CTA at the right end.

**9. Pick one primary action.**
Tell: "Get started", "Book a demo", "Try free", "Contact sales" side by side, all filled buttons. Fix: one filled
primary button per screen, at most one secondary (outline or text link) next to it; the same primary action
repeats down the page. Check: count filled buttons in the first viewport: 1.

**14. Hide internal labels.**
Tell: eyebrow tags above every heading ("FEATURES", "WHY US", "TESTIMONIALS"), section names that describe the
template, not the content. Fix: delete them; the heading itself says what the section is about.

**17. Group related content.**
Tell: a long run of equal sections with one idea each; price far from what it buys; FAQ answers repeating
features. Fix: group by the visitor's questions (what is it → does it work for me → what does it cost → how do I
start); put related facts in one block; merge duplicate sections.

**19. Show details on demand.**
Tell: every feature with three paragraphs, a wall of text before the first button. Fix: short default (one line per
item) and the detail behind `<details>`, a tab, a "More" link or a separate page.
```html
<details class="more"><summary>How syncing works</summary><p>Changes are saved locally first, then…</p></details>
```

## Copy and trust

**6. Drop fake badges.**
Tell: "★★★★★ 4.9 rating", "#1 Product of the Day", "Trusted by 10,000+ teams", logo walls of companies that are
not customers. Fix: only badges and logos you can link to or prove; otherwise remove them.

**10. Name the offer.**
Tell: the hero says "Transform the way you work" and nobody can tell what is sold. Fix: the headline says what it is
and for whom ("Timesheets for small construction crews"), the subline says the main benefit, the button says what
happens next ("Start a 14-day trial", not "Get started").

**15. Make copy specific.**
Tell: "seamless", "effortless", "unlock", "elevate", "powerful", "all-in-one", "revolutionize". Fix: replace each
with a fact: a number, a named feature, a time, a limit ("Exports to Excel in one click", "Setup takes 5 minutes").
Check: `grep -inE "seamless|effortless|unlock|elevate|revolution|empower|supercharge"` returns nothing.

**16. Replace vanity metrics.**
Tell: "10M+ requests", "99.99% uptime", "500% faster" with no source or context. Fix: one metric that matters to the
visitor, with context ("Average reply in 2 h 14 min, measured over March 2026"); if you have no real numbers, no
numbers.

**18. Show evidence.**
Tell: claims with no proof, generic testimonials ("Great product! - John D."). Fix: real screenshots of the product,
a short demo video or GIF, testimonials with full name, role, company and a specific result, case studies, links.
Placeholders are marked as placeholders.

**20. Pick a distinctive name.**
Tell: product or project called "Nexus", "Flowly", "Synergy", "AI Hub", "SmartDash", or the name is just the
category. Fix: suggest 5 names that are short, pronounceable, tied to the product's idea or origin, and not a
generic tech word; check the domain and that it is not an existing well-known product. The user chooses; never
rename silently.

## Finish check

Before you hand the page over, answer each in one line: font (1), gradients (2), nav ≤ 5 (3), container depth (4),
images (5), unprovable badges (6), decorative icons (7), colours (8), primary actions per screen (9), headline says
what it is (10), text contrast (11), type sizes (12), alignment (13), eyebrow labels (14), banned words (15),
metrics with sources (16), grouping (17), evidence (18), details on demand (19), name (20).
