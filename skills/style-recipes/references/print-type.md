# Print and typography styles

Reference for building websites in five print-derived visual styles: Editorial Design, Swiss Design, Minimalism, Maximalism and Luxury Typography. Each section gives traits, design tokens, a working demo and contrast checks.

## Editorial Design
A magazine-style page: serif headlines, a long readable text column set in two columns on wide screens, a drop cap, and a pull quote with a single rule above it.
**Fits:** long-form essays, magazine-style blogs, newsletters, case studies, publication landing pages. **Not:** dashboards and data tables, app UIs, short mobile-first pages with little text.
**Signature traits:**
- Serif headline and serif body; one display size per page, no decorative fonts.
- Two-column body text with a measure near 60-70 characters per line.
- One drop cap on the opening paragraph only.
- Pull quote in italic, set off by a 2px accent rule above it.
- Hairline rules instead of boxes; no cards, no shadows.
- Flush-left, ragged-right text; no justified text.

**Tokens:**
- background: #FAF8F3
- surface: #FFFFFF
- text: #1A1A1A
- muted text: #5C5852
- accent: #9E2A2B
- radius: 0
- border: 1px solid #1A1A1A for rules, hairline #D9D4C7 for dividers
- shadow: none
- display font: Newsreader (fallback Georgia, "Times New Roman", serif); body font: Source Serif 4 (fallback Georgia, serif)
- type scale: major third 1.25; body 18px/1.65; h2 clamp(36px, 5vw, 56px)
- spacing feel: airy, 8px base, 2rem column gap, 1em between paragraphs

```html
<section class="st-editorial">
  <h2>The quiet craft of the printed column</h2>
  <div class="st-editorial__body">
    <p class="st-editorial__lead">Every column begins with a decision about where the eye lands first. A good editor reads the page the way a reader does, top to bottom, and removes whatever stands in the way.</p>
    <p>Serif faces hold long lines well. Set them with a modest measure, generous leading and a clear step between headline, deck and body, and the page holds together without decoration.</p>
  </div>
  <blockquote class="st-editorial__quote">Set the type well and the words need no help.</blockquote>
  <a class="st-editorial__btn" href="#">Read the essay</a>
</section>
```

```css
.st-editorial{background:#FAF8F3;color:#1A1A1A;font:1.125rem/1.65 "Source Serif 4",Georgia,"Times New Roman",serif;max-width:60rem;margin:0 auto;padding:4rem 1.5rem}
.st-editorial h2{font:500 clamp(2.25rem,5vw,3.5rem)/1.1 Newsreader,Georgia,serif;margin:0 0 2rem}
.st-editorial__body{column-count:2;column-gap:2rem}
.st-editorial__body p{margin:0 0 1em}
.st-editorial__lead::first-letter{float:left;font:500 4.2em/.85 Newsreader,Georgia,serif;padding:.08em .1em 0 0;color:#9E2A2B}
.st-editorial__quote{font:italic 1.75rem/1.3 Newsreader,Georgia,serif;border-top:2px solid #9E2A2B;padding-top:1rem;margin:3rem 0 2rem;max-width:28ch}
.st-editorial__btn{display:inline-block;background:#9E2A2B;color:#FAF8F3;border:1px solid #9E2A2B;border-radius:0;padding:.75rem 1.5rem;text-decoration:none}
.st-editorial__btn:focus-visible{outline:3px solid #1A1A1A;outline-offset:3px}
@media (max-width:40rem){.st-editorial__body{column-count:1}}
```

**Contrast:** text #1A1A1A on #FAF8F3 16.4:1; button text #FAF8F3 on #9E2A2B 7.0:1. Both pass.
**Mistake:** AI versions put a drop cap on every section, add an italic pull quote to each block and run lines across the full 1200px width. Use one drop cap, a 60-70ch measure and one quote per page.

## Swiss Design
A strict modular layout: a 12-column grid, flush-left sans-serif type, large bold numerals, hairline rules and one red accent used for the single action.
**Fits:** corporate sites, annual reports, transport and wayfinding screens, architecture or design studio portfolios, data-led product pages. **Not:** playful consumer brands, emotional storytelling, pages that need several accent colours.
**Signature traits:**
- Visible 12-column grid; every block snaps to column lines.
- Flush-left, ragged-right text; never centred body copy.
- Bold grotesque sans-serif with tight tracking on large headlines.
- Oversized numerals used as graphic elements.
- One accent colour (red) reserved for the single primary action.
- Horizontal rules divide sections; no shadows, no rounded corners.

**Tokens:**
- background: #FFFFFF
- surface: #F2F2F0
- text: #111111
- muted text: #5A5A5A
- accent: #D52B1E
- radius: 0
- border: 1px solid #111111 (rules only)
- shadow: none
- display font: Archivo (fallback Arial, Helvetica, sans-serif); body font: Archivo (fallback Arial, Helvetica, sans-serif)
- type scale: perfect fourth 1.333; body 16-18px; numerals up to 8rem
- spacing feel: strict, 8px base, 24px gutters, grid-driven

```html
<section class="st-swiss">
  <h2>Clear structure, one signal</h2>
  <p class="st-swiss__text">A strict grid sets every element on a shared column line. Text aligns flush left, the rag stays natural, and a single red accent marks the one action that matters.</p>
  <div class="st-swiss__stats">
    <div class="st-swiss__stat"><span class="st-swiss__num">24</span><span>Projects shipped</span></div>
    <div class="st-swiss__stat"><span class="st-swiss__num">12</span><span>Grid columns</span></div>
    <div class="st-swiss__stat"><span class="st-swiss__num">1</span><span>Accent colour</span></div>
  </div>
  <a class="st-swiss__btn" href="#">Start the project</a>
</section>
```

```css
.st-swiss{background:#FFFFFF;color:#111111;font-family:Archivo,Arial,Helvetica,sans-serif;display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:2rem 1.5rem;padding:4rem 1.5rem}
.st-swiss h2{grid-column:1/span 8;font-size:clamp(2.5rem,6vw,4.5rem);font-weight:700;line-height:1;letter-spacing:-0.03em;margin:0}
.st-swiss__text{grid-column:1/span 5;font-size:1.125rem;line-height:1.5;margin:0}
.st-swiss__stats{grid-column:1/-1;display:grid;grid-template-columns:repeat(3,1fr);gap:1.5rem;border-top:1px solid #111111;padding-top:1.5rem}
.st-swiss__stat{display:flex;flex-direction:column;font-size:.875rem;color:#5A5A5A}
.st-swiss__num{font-size:clamp(4rem,10vw,8rem);font-weight:700;line-height:.9;letter-spacing:-0.04em;color:#111111}
.st-swiss__btn{grid-column:1/span 3;justify-self:start;background:#D52B1E;color:#FFFFFF;border:0;border-radius:0;padding:.875rem 1.5rem;font-weight:600;text-decoration:none}
.st-swiss__btn:focus-visible{outline:3px solid #111111;outline-offset:3px}
@media (max-width:48rem){.st-swiss h2,.st-swiss__text,.st-swiss__btn{grid-column:1/-1}.st-swiss__stats{grid-template-columns:1fr}}
```

**Contrast:** text #111111 on #FFFFFF 18.9:1; button text #FFFFFF on #D52B1E 5.0:1. Both pass.
**Mistake:** AI copies the look with centred headlines, random rotated blocks and three or four accent colours. Keep text flush left, use real grid columns and one accent only.

## Minimalism
Few elements on a near-white page: generous whitespace, one accent colour, no ornament, and a clear primary action. Structure comes from spacing and alignment alone.
**Fits:** product landing pages, SaaS onboarding, personal portfolios, single-action sign-up pages, product detail pages with few specs. **Not:** content-dense catalogues or dashboards, brands that need personality or warmth, pages where readers need to scan many items.
**Signature traits:**
- Large empty areas; section padding of 8rem or more.
- One accent colour, used only on the primary action.
- Thin 1px borders or none; no gradients, no textures.
- Single column of content with a narrow measure (about 40rem).
- Muted secondary text, dark primary text, still at 4.5:1 or above.
- Subtle, short transitions only on hover and focus.

**Tokens:**
- background: #FCFCFB
- surface: #FFFFFF
- text: #1C1C1C
- muted text: #6B6B6B
- accent: #2F5BEA
- radius: 8px
- border: 1px solid #E6E6E3
- shadow: none
- display font: Manrope (fallback system-ui, sans-serif); body font: Instrument Sans (fallback system-ui, -apple-system, "Segoe UI", sans-serif)
- type scale: minor third 1.2; body 17px/1.7; h2 clamp(32px, 4vw, 44px)
- spacing feel: very generous, 8px base, 8rem section padding

```html
<section class="st-minimal">
  <h2>One idea per screen</h2>
  <p>Remove everything that does not help the next action. Space carries the layout, and a single accent colour marks what to press.</p>
  <div class="st-minimal__card">Weekly plan: three tasks, nothing else.</div>
  <a class="st-minimal__btn" href="#">Start planning</a>
</section>
```

```css
.st-minimal{background:#FCFCFB;color:#1C1C1C;font:1.0625rem/1.7 "Instrument Sans",system-ui,-apple-system,"Segoe UI",sans-serif;max-width:40rem;margin:0 auto;padding:8rem 1.5rem}
.st-minimal h2{font:500 clamp(2rem,4vw,2.75rem)/1.2 Manrope,system-ui,sans-serif;letter-spacing:-0.01em;margin:0 0 1.5rem}
.st-minimal p{color:#6B6B6B;margin:0 0 3rem}
.st-minimal__card{border:1px solid #E6E6E3;border-radius:8px;padding:3rem 2rem;font-size:1.25rem;margin:0 0 3rem}
.st-minimal__btn{display:inline-block;background:#2F5BEA;color:#FFFFFF;border:0;border-radius:8px;padding:.875rem 1.75rem;font:inherit;font-weight:500;text-decoration:none;cursor:pointer}
.st-minimal__btn:focus-visible{outline:2px solid #2F5BEA;outline-offset:4px}
```

**Contrast:** text #1C1C1C on #FCFCFB 16.6:1; muted #6B6B6B on #FCFCFB 5.2:1; button text #FFFFFF on #2F5BEA 5.5:1. All pass.
**Mistake:** AI removes so much that buttons and labels disappear, and secondary text becomes pale grey below 4.5:1. Whitespace replaces clutter; it must not replace affordances. Keep a visible button, visible focus and readable grey.

## Maximalism
Loud, layered composition: saturated colour blocks stacked over each other, mixed type sizes from small labels to giant numerals, hard offset shadows and patterned fills, with a fixed reading order that still leads the eye.
**Fits:** music or event promotions, creative agency sites, festival and product launch pages, streetwear and fashion drops. **Not:** accessibility-critical long reading, finance or B2B tools, projects with a small asset budget and no room for a strong art direction.
**Signature traits:**
- Three to four saturated colours used as solid blocks, not gradients.
- Mixed type scale: very small labels next to oversized display words.
- Heavy black borders (4px) and hard offset shadows with no blur.
- Pills and rectangles side by side; shapes carry the layout.
- Patterns (stripes, dots) as fills on secondary blocks only.
- One dominant element per screen; the rest support it.

**Tokens:**
- background: #FFF4E0
- surface: #FF5A36 and #2A9D8F (layered blocks)
- text: #101010
- muted text: #3A3A3A
- accent: #6A00F4
- radius: 0 for blocks, 999px for pills
- border: 4px solid #101010
- shadow: 8px 8px 0 #101010 (hard, no blur)
- display font: Archivo Black (fallback Impact, sans-serif); body font: Bricolage Grotesque (fallback system-ui, sans-serif)
- type scale: about 1.6 (golden) from 14px labels to 144px numerals
- spacing feel: dense, 2rem gaps, blocks touch and overlap

```html
<section class="st-maximal">
  <div class="st-maximal__stack">
    <h2>Loud on purpose, still in order</h2>
    <p class="st-maximal__text">Colour blocks, stripes and oversized type compete for attention. Each block keeps one job, so the reading order runs from headline to action.</p>
    <a class="st-maximal__btn" href="#">Explore the collection</a>
  </div>
  <div class="st-maximal__block">
    <span class="st-maximal__big">07</span>
    <span>Layers in one view</span>
  </div>
</section>
```

```css
.st-maximal{background:#FFF4E0;color:#101010;font-family:"Bricolage Grotesque",system-ui,sans-serif;display:grid;grid-template-columns:1.4fr 1fr;gap:2rem;padding:3rem;border:4px solid #101010}
.st-maximal__stack{background:#FF5A36;border:4px solid #101010;box-shadow:8px 8px 0 #101010;padding:2rem}
.st-maximal h2{font-family:"Archivo Black",Impact,sans-serif;font-size:clamp(2.25rem,5vw,4rem);line-height:.95;text-transform:uppercase;margin:0 0 1.25rem}
.st-maximal__text{font-size:1.125rem;font-weight:500;margin:0 0 1.5rem}
.st-maximal__block{background:#2A9D8F;border:4px solid #101010;box-shadow:8px 8px 0 #101010;padding:2rem;display:flex;flex-direction:column;justify-content:flex-end}
.st-maximal__big{font:400 clamp(5rem,12vw,9rem)/.85 "Archivo Black",Impact,sans-serif}
.st-maximal__btn{display:inline-block;background:#6A00F4;color:#FFFFFF;border:4px solid #101010;border-radius:999px;padding:.75rem 1.5rem;font-weight:700;text-decoration:none}
.st-maximal__btn:focus-visible{outline:4px dashed #101010;outline-offset:4px}
@media (max-width:48rem){.st-maximal{grid-template-columns:1fr}}
```

**Contrast:** text #101010 on #FFF4E0 17.5:1 (on #FF5A36 block 6.1:1); button text #FFFFFF on #6A00F4 7.2:1. All pass.
**Mistake:** AI piles neon gradients, emoji, blurred glows and equal-weight elements, so nothing leads. Use three or four flat colours, one dominant element, hard shadows only and a fixed reading order.

## Luxury Typography
Type does the work: a high-contrast serif in black on ivory, centred short text blocks, wide tracking on small caps labels only, and dark gold used as a hairline or a label colour. Lots of space and slow, even leading.
**Fits:** jewellery, watches, hotels, fashion houses, perfume, high-end real estate, private-client services. **Not:** forms and dense body copy, small mobile screens, playful or youth-oriented brands.
**Signature traits:**
- High-contrast didone or transitional serif for headlines.
- Tracked uppercase labels (0.24em) on small text only, never on headlines.
- Restrained palette: black, ivory and gold; gold kept to hairlines and labels.
- Centred composition with long vertical spacing.
- Thin gold hairline as the only ornament.
- Generous leading (1.75) and body text in a light serif.

**Tokens:**
- background: #F7F3EA
- surface: #EFE9DC
- text: #111111
- muted text: #4A4A4A
- accent: #7A5C12 (text and labels); #C9A227 (hairlines only, not for text)
- radius: 0
- border: 1px solid #C9A227 (hairline only)
- shadow: none
- display font: Playfair Display (fallback "Bodoni 72", Didot, Georgia, serif); body font: Cormorant Garamond (fallback Garamond, Georgia, serif)
- type scale: perfect fourth 1.333; body 18px/1.75; labels 12px tracked; h2 clamp(40px, 6vw, 68px)
- spacing feel: very generous, 7rem section padding, centred blocks

```html
<section class="st-luxury">
  <p class="st-luxury__label">Private collection</p>
  <h2>Quiet, exact, unhurried</h2>
  <p class="st-luxury__text">Set the headline in a high-contrast serif and let the space around it do the work. Tracked capitals appear only on small labels, and gold stays on hairlines, never on body text.</p>
  <hr class="st-luxury__rule">
  <a class="st-luxury__btn" href="#">Request a viewing</a>
</section>
```

```css
.st-luxury{background:#F7F3EA;color:#111111;font:1.125rem/1.75 "Cormorant Garamond",Garamond,Georgia,serif;text-align:center;max-width:48rem;margin:0 auto;padding:7rem 1.5rem}
.st-luxury__label{font-size:.75rem;font-weight:600;letter-spacing:.24em;text-transform:uppercase;color:#7A5C12;margin:0 0 1.5rem}
.st-luxury h2{font:400 clamp(2.5rem,6vw,4.25rem)/1.1 "Playfair Display","Bodoni 72",Didot,Georgia,serif;margin:0 0 2rem}
.st-luxury__text{color:#4A4A4A;max-width:36rem;margin:0 auto 3rem}
.st-luxury__rule{width:6rem;height:1px;border:0;background:#C9A227;margin:0 auto 3rem}
.st-luxury__btn{display:inline-block;background:#111111;color:#F7F3EA;border:1px solid #111111;padding:1rem 2.25rem;font-size:.8125rem;letter-spacing:.18em;text-transform:uppercase;text-decoration:none}
.st-luxury__btn:focus-visible{outline:1px solid #7A5C12;outline-offset:4px}
```

**Contrast:** text #111111 on #F7F3EA 17.1:1; button text #F7F3EA on #111111 17.1:1; gold label #7A5C12 on #F7F3EA 5.6:1. All pass. Pure #C9A227 on ivory is about 2:1, so it is hairline-only.
**Mistake:** AI sets gold gradient text on white, thin light body copy in pale grey and a serif on every element. Use dark gold only for labels and hairlines, dark text for body, a medium weight for body serif and no gradients.
