# Artsy and handmade styles

Seven hand-made visual styles (Scrapbook, Surrealism, Conceptual Sketch, Ethereal, Bohemian, Victorian, Wabi-sabi), each with tokens, a small CSS-only demo section and contrast notes. Load the Google Fonts named in Tokens via a `<link>` in the page head, not `@import`; the demos fall back to generic stacks without them.

## Scrapbook

Slightly rotated paper cards on a kraft background, held down with translucent tape strips and written on in a handwritten heading face.

**Fits:** travel diaries, photographer or illustrator portfolios, hobby or school club pages, event memory pages. **Not:** banking, legal, B2B SaaS dashboards, dense documentation (the rotation and handwriting slow scanning).

**Signature traits:**
- Cards rotated 1-2deg, never more, with uneven spacing
- Translucent tape strips (`::before`) at the top edge of cards
- Handwritten heading face (Caveat), body in a casual sans (Patrick Hand)
- Kraft or cream paper tones with a faint dot grid
- Hard offset shadow, no blur
- Buttons with irregular corner radii, like cut paper

**Tokens:**
- background: #e8d5b0 (kraft, dot grid via gradient)
- surface: #fbf6ea (paper)
- text: #2b2118
- muted text: #5c4a3a
- accent: #b5432a (brick red)
- radius: 2-12px, uneven per corner
- border: none; cards use offset shadow `2px 4px 0 rgba(43,33,24,.18)`
- shadow: hard, offset, low alpha
- display font: Caveat (fallback `cursive`); body font: Patrick Hand (fallback `"Trebuchet MS", sans-serif`)
- spacing feel: loose and uneven, cards overlap their neighbours

```html
<section class="st-scrapbook">
  <h2>Summer trip log</h2>
  <p>Photos, ticket stubs and notes, pinned down with tape.</p>
  <button class="btn" type="button">Add to album</button>
  <div class="card">
    <p>Lake day. Sunburn, but worth it.</p>
  </div>
</section>
```

```css
.st-scrapbook {
  background-color: #e8d5b0;
  background-image: radial-gradient(rgba(91, 64, 40, 0.12) 1px, transparent 1px);
  background-size: 14px 14px;
  color: #2b2118;
  font-family: "Patrick Hand", "Trebuchet MS", sans-serif;
  padding: 48px 24px 72px;
}
.st-scrapbook h2 {
  font-family: "Caveat", cursive;
  font-size: 48px;
  color: #b5432a;
  margin: 0 0 8px;
}
.st-scrapbook .card {
  position: relative;
  max-width: 320px;
  margin: 36px 0 0 24px;
  padding: 24px 20px;
  background: #fbf6ea;
  transform: rotate(-2deg);
  box-shadow: 2px 4px 0 rgba(43, 33, 24, 0.18);
}
.st-scrapbook .card::before {
  content: "";
  position: absolute;
  top: -12px;
  left: 50%;
  width: 96px;
  height: 26px;
  margin-left: -48px;
  background: rgba(255, 240, 190, 0.75);
  transform: rotate(3deg);
}
.st-scrapbook .btn {
  margin-top: 28px;
  padding: 12px 22px;
  border: 0;
  border-radius: 4px 12px 3px 14px;
  background: #b5432a;
  color: #ffffff;
  font: inherit;
  font-size: 20px;
  cursor: pointer;
  transform: rotate(1deg);
}
.st-scrapbook .btn:focus-visible {
  outline: 3px solid #2b2118;
  outline-offset: 3px;
}
```

**Contrast:** text #2b2118 on #e8d5b0 = 10.93:1; button text #ffffff on #b5432a = 5.52:1.

**Mistake:** every card rotated the same way, plus clip-art stickers and emoji. Vary the angles within 1-2deg, cap at 3 cards, and let the paper stay plain.

## Surrealism

A dreamlike composition on a soft sky gradient: one oversized floating disc, a shard shape at an odd angle, and a calm, literal layout that makes the impossible scale feel deliberate.

**Fits:** gallery or exhibition launches, album or EP pages, festival landing pages, creative agency heroes. **Not:** healthcare, finance forms, long-form reading (the busy background hurts legibility); accessibility-critical flows where decorative shapes compete with focus.

**Signature traits:**
- One focal object at impossible scale (oversized sphere, tiny figure, huge key)
- Soft sky gradient from pale blue to dusty pink
- Few floating shapes, placed at unexpected positions, never a pile
- Serif display headings (Cormorant Garamond) over a neutral sans body
- Pill buttons with solid colour, no gradient
- Generous empty space around the focal object

**Tokens:**
- background: linear-gradient #cfe3f5 (top) to #f3d6e8 (bottom)
- surface: #fdfcff
- text: #1d1b3a
- muted text: #4a4670
- accent: #6a3fb5 (violet); focal disc #e9b96e
- radius: 999px for buttons, 0 for panels
- border: none
- shadow: none; depth from scale and overlap only
- display font: Cormorant Garamond (fallback `Georgia, serif`); body font: Mulish (fallback `system-ui, sans-serif`)
- spacing feel: airy, with one dense corner for contrast

```html
<section class="st-surreal">
  <h2>The clock melts at noon</h2>
  <p>A small exhibition of impossible objects, opening Friday.</p>
  <button class="btn" type="button">See the works</button>
  <div class="orb" aria-hidden="true"></div>
  <div class="shard" aria-hidden="true"></div>
</section>
```

```css
.st-surreal {
  position: relative;
  overflow: hidden;
  padding: 72px 24px 96px;
  background: linear-gradient(180deg, #cfe3f5 0%, #f3d6e8 100%);
  color: #1d1b3a;
  font-family: "Mulish", system-ui, sans-serif;
}
.st-surreal h2 {
  max-width: 14ch;
  font-family: "Cormorant Garamond", Georgia, serif;
  font-weight: 500;
  font-size: 56px;
  line-height: 1.05;
  margin: 0 0 12px;
}
.st-surreal p {
  max-width: 36ch;
  margin: 0 0 28px;
}
.st-surreal .orb {
  position: absolute;
  right: -40px;
  top: 10%;
  width: 320px;
  height: 320px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #fff8e6, #e9b96e 60%, #c98a3d);
}
.st-surreal .shard {
  position: absolute;
  left: 6%;
  bottom: 12%;
  width: 110px;
  height: 110px;
  background: #6a3fb5;
  opacity: 0.25;
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
  transform: rotate(18deg);
}
.st-surreal .btn {
  padding: 14px 28px;
  border: 0;
  border-radius: 999px;
  background: #6a3fb5;
  color: #ffffff;
  font: 600 16px/1 "Mulish", system-ui, sans-serif;
  cursor: pointer;
}
.st-surreal .btn:focus-visible {
  outline: 3px solid #1d1b3a;
  outline-offset: 4px;
}
```

**Contrast:** text #1d1b3a on #cfe3f5 = 12.57:1 (12.28:1 on #f3d6e8, the lower-contrast gradient end); button text #ffffff on #6a3fb5 = 7.02:1.

**Mistake:** a dozen floating shapes at random sizes, which reads as clutter and stock "AI blob" art. Use one focal object and one secondary shape, and keep headings out of the shapes' path.

## Conceptual Sketch

Pencil and ink line work on off-white paper: hand-drawn borders with irregular corners, underlines that look drawn, and a restrained blue ink accent.

**Fits:** design studio and illustrator portfolios, architecture or product-concept pages, workshop and brainstorm sign-ups, notebook-style documentation intros. **Not:** data tables and dashboards (thin irregular lines hurt scanning), e-commerce checkout, forms where precise alignment matters.

**Signature traits:**
- Irregular border-radius on frames and buttons, so each corner differs
- Paper off-white background with faint diagonal hatching
- Ink-blue accent used for underlines and the primary button only
- Handwritten display heading (Kalam), neutral sans body
- Hard 1-2px dark outlines, no soft shadows
- Dashed focus rings that look like pencil marks

**Tokens:**
- background: #f7f4ec (paper)
- surface: #fffdf7
- text: #1f1f1f
- muted text: #555049
- accent: #1d4e89 (ink blue)
- radius: irregular, `255px 15px 225px 15px / 15px 225px 15px 255px` and its mirror
- border: 2px solid #1f1f1f
- shadow: none, or a hard offset `4px 5px 0 rgba(31,31,31,.15)`
- display font: Kalam (fallback `cursive`); body font: Atkinson Hyperlegible (fallback `sans-serif`)
- spacing feel: structured, with sketched frames around content blocks

```html
<section class="st-sketch">
  <h2>Concept sketches, week 12</h2>
  <p>Rough ideas before the grid gets involved. Comments welcome in the margin.</p>
  <button class="btn" type="button">Open the board</button>
  <div class="frame">
    <p>Three layouts, one wall, no rules yet.</p>
  </div>
</section>
```

```css
.st-sketch {
  padding: 48px 24px 72px;
  background-color: #f7f4ec;
  color: #1f1f1f;
  font-family: "Atkinson Hyperlegible", sans-serif;
}
.st-sketch h2 {
  font-family: "Kalam", cursive;
  font-weight: 700;
  font-size: 40px;
  margin: 0 0 8px;
}
.st-sketch .frame {
  position: relative;
  max-width: 420px;
  margin-top: 32px;
  padding: 28px;
  background-color: #fffdf7;
  background-image: repeating-linear-gradient(-45deg, transparent 0 13px, rgba(31, 31, 31, 0.05) 13px 14px);
  border: 2px solid #1f1f1f;
  border-radius: 255px 15px 225px 15px / 15px 225px 15px 255px;
}
.st-sketch .frame p {
  margin: 0;
}
.st-sketch .btn {
  padding: 12px 24px;
  border: 2px solid #1f1f1f;
  border-radius: 15px 255px 15px 225px / 225px 15px 255px 15px;
  background: #1d4e89;
  color: #ffffff;
  font: 600 16px "Atkinson Hyperlegible", sans-serif;
  cursor: pointer;
}
.st-sketch .btn:focus-visible {
  outline: 2px dashed #1d4e89;
  outline-offset: 4px;
}
```

**Contrast:** text #1f1f1f on #f7f4ec = 15.00:1; button text #ffffff on #1d4e89 = 8.39:1.

**Mistake:** a wobble SVG filter applied to all text, which blurs body copy and looks like a bad effect. Keep text crisp; apply the hand-drawn look only to borders, underlines and the occasional arrow.

## Ethereal

A pale, airy page with thin serif headings, soft blurred light shapes behind content, and a lot of empty space.

**Fits:** yoga and meditation studios, spa or wellness brands, bridal and stationery, quiet editorial landing pages. **Not:** high-density information, sales pages with many CTAs, anything for low-vision users unless the text contrast is verified (the pale palette is a trap).

**Signature traits:**
- Very pale lilac and mist backgrounds with one or two blurred light blobs
- Thin serif headings at large size (Cormorant Garamond, weight 300)
- Light-weight sans body with generous line height
- Translucent white panels with hairline borders
- Small uppercase letter-spaced buttons, pill-shaped
- Vertical padding far larger than horizontal

**Tokens:**
- background: #f6f3fb
- surface: rgba(255,255,255,.6) panels, #ffffff base
- text: #3a3550 (keep dark; never grey-on-lilac)
- muted text: #5d5873
- accent: #7a5fb0
- radius: 4px panels, 999px buttons
- border: 1px solid rgba(122,95,176,.18)
- shadow: none
- display font: Cormorant Garamond weight 300 (fallback `Georgia, serif`); body font: Lato weight 300 (fallback `sans-serif`)
- spacing feel: very airy, 96px vertical rhythm

```html
<section class="st-ethereal">
  <h2>Breathe, slowly</h2>
  <p>Gentle morning classes for people who need a quieter start to the day.</p>
  <button class="btn" type="button">Book a class</button>
  <div class="glow-card">
    <p>Small groups, soft light, no phones on the mat.</p>
  </div>
</section>
```

```css
.st-ethereal {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  padding: 96px 32px;
  background: #f6f3fb;
  color: #3a3550;
  font-family: "Lato", sans-serif;
  font-weight: 300;
}
.st-ethereal::before,
.st-ethereal::after {
  content: "";
  position: absolute;
  z-index: -1;
  border-radius: 50%;
  filter: blur(10px);
}
.st-ethereal::before {
  width: 420px;
  height: 420px;
  right: -120px;
  top: -140px;
  background: radial-gradient(circle, #d9ccf2 0%, rgba(217, 204, 242, 0) 70%);
}
.st-ethereal::after {
  width: 300px;
  height: 300px;
  left: -80px;
  bottom: -120px;
  background: radial-gradient(circle, #cfe6f0 0%, rgba(207, 230, 240, 0) 70%);
}
.st-ethereal h2 {
  font-family: "Cormorant Garamond", Georgia, serif;
  font-weight: 300;
  font-size: 60px;
  line-height: 1.1;
  margin: 0 0 16px;
}
.st-ethereal p {
  max-width: 44ch;
  line-height: 1.8;
}
.st-ethereal .glow-card {
  max-width: 360px;
  margin-top: 40px;
  padding: 28px;
  background: rgba(255, 255, 255, 0.6);
  border: 1px solid rgba(122, 95, 176, 0.18);
  border-radius: 4px;
}
.st-ethereal .btn {
  margin-bottom: 8px;
  padding: 14px 32px;
  border: 0;
  border-radius: 999px;
  background: #7a5fb0;
  color: #ffffff;
  font: 400 15px "Lato", sans-serif;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
}
.st-ethereal .btn:focus-visible {
  outline: 1px solid #7a5fb0;
  outline-offset: 6px;
}
```

**Contrast:** text #3a3550 on #f6f3fb = 10.60:1; button text #ffffff on #7a5fb0 = 5.13:1.

**Mistake:** pale grey body text on pale lilac, so the page looks elegant in a screenshot and unreadable on a phone. Keep body text dark (#3a3550 or darker) and use weight 300 only for headings.

## Bohemian

Warm earthy tones (terracotta, mustard, olive) on cream, with organic shapes, arches and a band of pattern as a border.

**Fits:** boutique and textile shops, cafes, festival and retreat sites, travel rentals, craft makers. **Not:** corporate or legal pages, tech dashboards, minimal brands (the palette and pattern read as loud); high-contrast accessibility needs with busy patterns behind text.

**Signature traits:**
- Terracotta, mustard and olive accents on cream
- Pattern band used as a border (stripes or dots), in one place only
- Arch and rounded-top shapes as image frames
- Soft serif display (Young Serif) with a warm sans body
- Asymmetric pill buttons with one squared corner
- Dot-grid texture kept low-contrast

**Tokens:**
- background: #f3e3cc (cream)
- surface: #fbf1e2
- text: #3b2a1a
- muted text: #6b5440
- accent: #a4502a (terracotta); secondary olive #5b6b2e, mustard #c98a3d
- radius: 999px with one squared corner (`999px 999px 999px 4px`)
- border: 16px pattern via `border-image` with a repeating gradient
- shadow: none
- display font: Young Serif (fallback `Georgia, serif`); body font: Work Sans (fallback `sans-serif`)
- spacing feel: comfortable and generous, with arches as breaks

```html
<section class="st-boho">
  <h2>Market days and slow mornings</h2>
  <p>Hand-dyed textiles, clay cups and a small garden table on the terrace.</p>
  <button class="btn" type="button">Visit the shop</button>
  <div class="arch" aria-hidden="true"></div>
</section>
```

```css
.st-boho {
  padding: 56px 28px 64px;
  border: 16px solid transparent;
  border-image: repeating-linear-gradient(90deg, #a4502a 0 12px, #5b6b2e 12px 16px, #c98a3d 16px 28px) 16;
  background-color: #f3e3cc;
  color: #3b2a1a;
  font-family: "Work Sans", sans-serif;
}
.st-boho h2 {
  max-width: 16ch;
  font-family: "Young Serif", Georgia, serif;
  font-weight: 600;
  font-size: 44px;
  line-height: 1.1;
  color: #a4502a;
  margin: 0 0 12px;
}
.st-boho p {
  max-width: 46ch;
  line-height: 1.6;
}
.st-boho .arch {
  width: 200px;
  height: 240px;
  margin-top: 28px;
  border-radius: 100px 100px 18px 18px;
  background-color: #5b6b2e;
  background-image: radial-gradient(#f3e3cc 3px, transparent 4px);
  background-size: 24px 24px;
}
.st-boho .btn {
  margin-bottom: 24px;
  padding: 14px 30px;
  border: 0;
  border-radius: 999px 999px 999px 4px;
  background: #a4502a;
  color: #ffffff;
  font: 600 16px "Work Sans", sans-serif;
  cursor: pointer;
}
.st-boho .btn:focus-visible {
  outline: 3px solid #5b6b2e;
  outline-offset: 3px;
}
```

**Contrast:** text #3b2a1a on #f3e3cc = 10.88:1; button text #ffffff on #a4502a = 5.59:1.

**Mistake:** pattern on every section, plus a rainbow of accents, which turns the page into a costume. Use one pattern band and one arch, and keep the rest of the palette to the three earth tones.

## Victorian

Ornate framing, deep forest green and burgundy surfaces, gold rules and a classic serif, all in a formal, print-like layout.

**Fits:** heritage hotels and museums, whisky, tea or tobacco brands, wedding stationery, traditional notary or law firms. **Not:** mobile-first apps, fast e-commerce, youth or streetwear brands; heavy ornament slows reading and suits only short copy.

**Signature traits:**
- Double-line gold frame around the page or a block
- Deep forest green background, burgundy buttons
- Display serif with small caps (IM Fell English), body serif (Libre Baskerville)
- Small decorative plaque with letter-spaced small caps
- Flat gold, not shiny gradients
- Centred, symmetrical layout

**Tokens:**
- background: #14301f (forest)
- surface: #1c3d2b
- text: #f3e7c9 (cream)
- muted text: #c9b98f
- accent: #c9a24a (gold); burgundy button #6b1e2b
- radius: 0 (square corners)
- border: 3px double #c9a24a
- shadow: none; inset rings for the frame
- display font: IM Fell English (fallback `Georgia, serif`); body font: Libre Baskerville (fallback `Georgia, serif`)
- spacing feel: formal and symmetrical, centred blocks

```html
<section class="st-victorian">
  <h2>The Gilded Parlour</h2>
  <p>Established for guests who still write letters and dress for dinner.</p>
  <div class="plaque">Est. 1881</div>
  <br>
  <button class="btn" type="button">Reserve a table</button>
</section>
```

```css
.st-victorian {
  padding: 56px 32px 64px;
  background: #14301f;
  color: #f3e7c9;
  font-family: "Libre Baskerville", Georgia, serif;
  text-align: center;
  box-shadow: inset 0 0 0 10px #14301f, inset 0 0 0 12px #c9a24a;
}
.st-victorian h2 {
  font-family: "IM Fell English", Georgia, serif;
  font-weight: 400;
  font-size: 44px;
  letter-spacing: 0.02em;
  color: #c9a24a;
  margin: 0 0 12px;
}
.st-victorian p {
  max-width: 44ch;
  margin: 0 auto 28px;
  line-height: 1.7;
}
.st-victorian .plaque {
  display: inline-block;
  margin-bottom: 28px;
  padding: 16px 36px;
  border: 3px double #c9a24a;
  color: #c9a24a;
  font-variant: small-caps;
  letter-spacing: 0.12em;
  box-shadow: inset 0 0 0 4px #14301f, inset 0 0 0 5px #c9a24a;
}
.st-victorian .btn {
  padding: 12px 32px;
  border: 2px solid #c9a24a;
  border-radius: 0;
  background: #6b1e2b;
  color: #f7ecd0;
  font: 16px "Libre Baskerville", Georgia, serif;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
}
.st-victorian .btn:focus-visible {
  outline: 2px solid #c9a24a;
  outline-offset: 4px;
}
```

**Contrast:** text #f3e7c9 on #14301f = 11.60:1; button text #f7ecd0 on #6b1e2b = 9.68:1.

**Mistake:** gold gradients, glossy bevels and ornament on every heading, which looks like a casino. Use flat gold on two or three elements only, and keep body text in the serif at a readable size.

## Wabi-sabi

Muted clay, stone and ash tones, an asymmetric layout with large empty areas, and slightly uneven natural shapes, with nothing shiny.

**Fits:** ceramics and pottery studios, tea houses, minimalist architecture, slow-living blogs, seasonal restaurant menus. **Not:** promotional sales pages, data dashboards, high-energy brands (the stillness reads as empty or unfinished).

**Signature traits:**
- Muted clay, stone and ash palette, no pure white or black
- Asymmetric layout: text blocks offset to the right, large left margin
- Irregular organic shapes (stones, pebbles) instead of perfect circles
- Flat colour, no shadows or gloss
- Strict alignment on one axis; irregularity only in shapes and spacing
- Fine grain texture at very low alpha

**Tokens:**
- background: #e9e4da (ash), grain via radial gradient at 4% alpha
- surface: #f3efe8
- text: #3a3631
- muted text: #5f584e
- accent: #7a5540 (clay); stone shape #a89a8a
- radius: 2px buttons, irregular blob radii on shapes
- border: none
- shadow: none
- display font: Newsreader (fallback `Georgia, serif`); body font: Source Sans 3 (fallback `sans-serif`)
- spacing feel: very spacious, asymmetric margins

```html
<section class="st-wabi">
  <h2>Slow glaze, uneven edges</h2>
  <p>Each bowl is thrown by hand and fired once, so no two are the same.</p>
  <button class="btn" type="button">See the kiln notes</button>
  <div class="stone" aria-hidden="true"></div>
</section>
```

```css
.st-wabi {
  padding: 112px 40px 96px 12%;
  background-color: #e9e4da;
  background-image: radial-gradient(rgba(58, 54, 49, 0.04) 1px, transparent 1px);
  background-size: 7px 9px;
  color: #3a3631;
  font-family: "Source Sans 3", sans-serif;
}
.st-wabi h2 {
  max-width: 14ch;
  font-family: "Newsreader", Georgia, serif;
  font-weight: 400;
  font-size: 44px;
  line-height: 1.15;
  margin: 0 0 20px;
}
.st-wabi p {
  max-width: 38ch;
  margin: 0 0 36px 18%;
  line-height: 1.8;
}
.st-wabi .stone {
  width: 140px;
  height: 110px;
  margin-left: 58%;
  background: #a89a8a;
  border-radius: 52% 48% 60% 40% / 45% 55% 45% 55%;
}
.st-wabi .btn {
  margin-left: 18%;
  padding: 12px 26px;
  border: 0;
  border-radius: 2px;
  background: #7a5540;
  color: #f5efe6;
  font: 500 16px "Source Sans 3", sans-serif;
  cursor: pointer;
}
.st-wabi .btn:focus-visible {
  outline: 1px solid #3a3631;
  outline-offset: 5px;
}
```

**Contrast:** text #3a3631 on #e9e4da = 9.46:1; button text #f5efe6 on #7a5540 = 5.74:1.

**Mistake:** "imperfect" done as random blobs, drop shadows and rustic textures, which looks sloppy. Keep the palette flat, the alignment strict on one axis, and let the empty space do the work.
