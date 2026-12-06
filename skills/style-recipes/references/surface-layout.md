# Surface and layout styles

Reference for building four surface/layout styles (Glassmorphism, Neumorphism, Neo-Brutalism, Bento Grid) with plain HTML and CSS, including contrast limits and the common failure modes.

## Glassmorphism
A translucent frosted panel floating over a colourful, blurred background, with a thin light edge and a soft large shadow.

**Fits:** login or settings overlays, media player controls over imagery, app dashboards with a gradient hero, modal dialogs. **Not:** dense data tables, body text over busy photos without a scrim, low-end or mobile-heavy pages (backdrop blur costs GPU time), pages with no imagery or colour behind the panel.

**Signature traits:**
- Panel fill is white at ~72% alpha (or dark equivalent), so the backdrop shows through
- `backdrop-filter: blur()` on the panel, usually with `saturate()`
- 1px light border (`rgb(255 255 255 / 0.6)`) acting as the glass edge
- Soft, large, low-opacity shadow; no hard edges
- Background is a multi-colour gradient or blurred shapes, never flat
- Rounded corners 16-24px

**Tokens:**
- background: radial pink + cyan gradients over `linear-gradient(135deg, #4c1d95, #1e3a8a)`
- surface: `rgb(255 255 255 / 0.72)` + `blur(16px)`
- text: #0f172a
- muted text: #475569
- accent: #4338ca
- radius: 20px
- border: 1px `rgb(255 255 255 / 0.6)`
- shadow: `0 8px 32px rgb(15 23 42 / 0.25)`
- fonts: Urbanist (display), Figtree (body); fallback `system-ui, sans-serif`
- spacing: generous, 2rem panel padding, 1.25rem between blocks

```html
<section class="st-glass">
  <div class="card">
    <h2>Glass panel</h2>
    <p>Translucent surface over a colourful backdrop. Text stays readable on the frosted fill.</p>
    <button class="btn">Get started</button>
  </div>
</section>
```

```css
.st-glass {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 2rem;
  font-family: Figtree, system-ui, sans-serif;
  color: #0f172a;
  background:
    radial-gradient(circle at 20% 20%, #f472b6 0, transparent 40%),
    radial-gradient(circle at 80% 70%, #22d3ee 0, transparent 45%),
    linear-gradient(135deg, #4c1d95, #1e3a8a);
}
.st-glass .card {
  max-width: 28rem;
  padding: 2rem;
  border-radius: 20px;
  background: rgb(255 255 255 / 0.72);
  backdrop-filter: blur(16px) saturate(140%);
  -webkit-backdrop-filter: blur(16px) saturate(140%);
  border: 1px solid rgb(255 255 255 / 0.6);
  box-shadow: 0 8px 32px rgb(15 23 42 / 0.25);
}
@supports not (backdrop-filter: blur(1px)) {
  .st-glass .card { background: #ffffff; }
}
.st-glass h2 {
  margin: 0 0 0.5rem;
  font-family: Urbanist, system-ui, sans-serif;
  font-size: 1.75rem;
  line-height: 1.2;
}
.st-glass p { margin: 0 0 1.25rem; line-height: 1.6; }
.st-glass .btn {
  padding: 0.75rem 1.25rem;
  border: 0;
  border-radius: 12px;
  background: #4338ca;
  color: #ffffff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.st-glass .btn:hover { background: #3730a3; }
.st-glass .btn:focus-visible { outline: 3px solid #0f172a; outline-offset: 3px; }
```

- **Contrast:** #0f172a on the panel (worst case over #1e3a8a backdrop) ~10.7:1. #ffffff on #4338ca 7.9:1.
- **Mistake:** glass on a flat grey or white background shows nothing, so it looks like a plain card. Put colour or shapes behind the panel. Also avoid alpha below ~0.6 on the panel: body text fails.

## Neumorphism
Soft extruded surfaces in the same colour as the page, lit from the top-left, with a light and a dark shadow pair and no hard outlines.

**Fits:** single-screen widgets (music player, timer, thermostat), settings with a few toggles, minimal one-screen forms, calculators. **Not:** pages with many interactive controls (affordance collapses), text-heavy content, public or accessibility-critical sites where low-contrast edges are a problem.

**Signature traits:**
- Surface colour equals the background colour (for example #e0e5ec on #e0e5ec)
- Paired shadows: light top-left, dark bottom-right, both soft (`9px 9px 18px` style)
- Pressed state uses inset shadows
- Monochrome palette with one muted accent
- Large radius (2rem cards, 1rem buttons)
- Almost no borders; depth comes from shadow alone

**Tokens:**
- background: #e0e5ec
- surface: #e0e5ec (same as background)
- text: #2d3748
- muted text: #5b6478
- accent: #3730a3
- radius: 32px card, 16px button
- border: 1px #5b6478 on buttons only (soft shadow alone is not an affordance)
- shadow: `9px 9px 18px #a3b1c6, -9px -9px 18px #ffffff`
- fonts: Outfit (display), Nunito Sans (body); fallback `system-ui, sans-serif`
- spacing: airy, 2.5rem card padding, 1.75rem before the button

```html
<section class="st-neu">
  <div class="card">
    <h2>Soft surface</h2>
    <p>Extruded panel in the page colour. The button keeps a border and a dark label so it reads as clickable.</p>
    <button class="btn">Continue</button>
  </div>
</section>
```

```css
.st-neu {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 2rem;
  font-family: "Nunito Sans", system-ui, sans-serif;
  color: #2d3748;
  background: #e0e5ec;
}
.st-neu .card {
  max-width: 26rem;
  padding: 2.5rem;
  border-radius: 32px;
  background: #e0e5ec;
  box-shadow: 9px 9px 18px #a3b1c6, -9px -9px 18px #ffffff;
}
.st-neu h2 {
  margin: 0 0 0.5rem;
  font-family: Outfit, system-ui, sans-serif;
  font-size: 1.75rem;
}
.st-neu p { margin: 0 0 1.75rem; line-height: 1.6; }
.st-neu .btn {
  padding: 0.9rem 1.5rem;
  border: 1px solid #5b6478;
  border-radius: 16px;
  background: #e0e5ec;
  color: #3730a3;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 6px 6px 12px #a3b1c6, -6px -6px 12px #ffffff;
}
.st-neu .btn:active {
  box-shadow: inset 4px 4px 8px #a3b1c6, inset -4px -4px 8px #ffffff;
}
.st-neu .btn:focus-visible { outline: 3px solid #3730a3; outline-offset: 4px; }
```

- **Contrast:** #2d3748 on #e0e5ec ~9.5:1. Button text #3730a3 on #e0e5ec ~7.9:1. Button border #5b6478 vs background ~4.7:1 (non-text 3:1 met).
- **Mistake:** light grey labels (for example #a0aec0 on #e0e5ec, ~2:1) and shadow-only buttons. Both look elegant in screenshots and fail on real screens. Keep a dark label and a visible edge; cap shadow depth so it does not turn muddy.

## Neo-Brutalism
Flat saturated fills, thick black outlines, hard offset shadows with zero blur, oversized display type, and small corner radii.

**Fits:** indie product landing pages, creative portfolios, developer-tool marketing, playful event or launch pages. **Not:** banking, healthcare or legal sites (reads unserious), long-form reading, dense dashboards (outlines pile up into noise).

**Signature traits:**
- 3-4px solid black border on every box and button
- Hard shadow with no blur: `4px 4px 0 #000` or `8px 8px 0 #000`
- Flat, saturated accent fills (yellow, pink, blue) on a cream background
- Oversized uppercase display headings
- Small radius (4-8px), never pill-shaped
- Buttons "press" by moving toward the shadow on hover/active

**Tokens:**
- background: #fffbeb
- surface: #ffffff
- text: #000000
- muted text: #374151
- accent: #facc15
- radius: 6px
- border: 4px solid #000000
- shadow: `8px 8px 0 #000000` (card), `4px 4px 0 #000000` (button)
- fonts: Archivo Black (display), Work Sans (body); fallback `Impact, sans-serif` / `system-ui, sans-serif`
- spacing: tight and blocky, 2rem card padding, 1.5rem gaps

```html
<section class="st-neobrutal">
  <div class="card">
    <h2>Ship it loud</h2>
    <p>Hard edges, black outlines and a hard offset shadow. Nothing is blurred or faded.</p>
    <button class="btn">Try it free</button>
  </div>
</section>
```

```css
.st-neobrutal {
  min-height: 100vh;
  padding: 3rem 1.5rem;
  display: grid;
  place-items: center;
  font-family: "Work Sans", system-ui, sans-serif;
  color: #000000;
  background: #fffbeb;
}
.st-neobrutal .card {
  max-width: 34rem;
  padding: 2rem;
  background: #ffffff;
  border: 4px solid #000000;
  border-radius: 6px;
  box-shadow: 8px 8px 0 #000000;
}
.st-neobrutal h2 {
  margin: 0 0 0.75rem;
  font-family: "Archivo Black", Impact, sans-serif;
  font-size: 2.25rem;
  line-height: 1.05;
  text-transform: uppercase;
}
.st-neobrutal p { margin: 0 0 1.5rem; line-height: 1.5; }
.st-neobrutal .btn {
  padding: 0.85rem 1.5rem;
  border: 4px solid #000000;
  border-radius: 6px;
  background: #facc15;
  color: #000000;
  font: 700 1rem/1 "Work Sans", system-ui, sans-serif;
  box-shadow: 4px 4px 0 #000000;
  cursor: pointer;
}
.st-neobrutal .btn:hover { transform: translate(2px, 2px); box-shadow: 2px 2px 0 #000000; }
.st-neobrutal .btn:active { transform: translate(4px, 4px); box-shadow: 0 0 0 #000000; }
.st-neobrutal .btn:focus-visible { outline: 4px solid #2563eb; outline-offset: 4px; }
```

- **Contrast:** #000000 on #ffffff 21:1 (card), #000000 on #fffbeb ~20:1. Button text #000000 on #facc15 ~13.7:1.
- **Mistake:** soft blurred shadows (`0 10px 30px rgba(...)`) and thin 1px borders. That is a generic card with a sticker name. Use 3-4px black outlines and a zero-blur offset shadow; keep to one or two accent colours per screen.

## Bento Grid
A modular grid of rectangular tiles with mixed column and row spans, each tile holding one idea, on a light neutral page.

**Fits:** product feature overviews, portfolio or about pages mixing text, images and stats, KPI summary dashboards, app home screens. **Not:** linear long-form content, pages with only one message, data tables that need row-by-row comparison, pages with more than ~7 tiles (scanning breaks down).

**Signature traits:**
- Strict CSS grid with `grid-template-areas`; tiles span 1x1, 2x1, 1x2, 2x2
- One topic per tile, each with its own padding and heading
- Light surfaces with 1px hairline borders, little or no shadow
- Tiles carry an oversized number, icon or media to anchor them
- Consistent gap (1rem) and radius (20px) across all tiles
- Hero tile is the largest; the hierarchy is clear from size alone

**Tokens:**
- background: #f5f5f7
- surface: #ffffff
- text: #111827
- muted text: #4b5563
- accent: #2563eb
- radius: 20px tiles, 12px buttons
- border: 1px #e5e7eb
- shadow: none (optional `0 1px 2px rgb(0 0 0 / 0.05)`)
- fonts: Onest (display and body); fallback `system-ui, sans-serif`
- spacing: 1rem grid gap, 1.5rem tile padding

```html
<section class="st-bento">
  <div class="grid">
    <article class="tile t-intro">
      <h2>One product, five facts</h2>
      <p>Each tile holds one idea. The large tile sets the hierarchy.</p>
      <button class="btn">See details</button>
    </article>
    <article class="tile t-stat"><strong>98%</strong><span>uptime last quarter</span></article>
    <article class="tile t-media"><span>Media tile</span></article>
    <article class="tile t-feat"><h3>Feature</h3><p>Wide tile across two columns.</p></article>
    <article class="tile t-note"><p>Short note.</p></article>
  </div>
</section>
```

```css
.st-bento {
  min-height: 100vh;
  padding: 2rem;
  font-family: Onest, system-ui, sans-serif;
  color: #111827;
  background: #f5f5f7;
}
.st-bento .grid {
  display: grid;
  gap: 1rem;
  max-width: 64rem;
  margin: 0 auto;
  grid-template-columns: repeat(4, 1fr);
  grid-template-rows: repeat(3, minmax(9rem, auto));
  grid-template-areas:
    "intro intro stat  media"
    "intro intro stat  media"
    "feat  feat  note  media";
}
.st-bento .tile {
  padding: 1.5rem;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  border-radius: 20px;
}
.st-bento .t-intro { grid-area: intro; }
.st-bento .t-stat  { grid-area: stat; }
.st-bento .t-media { grid-area: media; }
.st-bento .t-feat  { grid-area: feat; }
.st-bento .t-note  { grid-area: note; }
.st-bento .t-stat strong { display: block; font-size: 2.5rem; }
.st-bento .btn {
  padding: 0.7rem 1.1rem;
  border: 0;
  border-radius: 12px;
  background: #2563eb;
  color: #ffffff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.st-bento .btn:focus-visible { outline: 3px solid #111827; outline-offset: 3px; }
@media (max-width: 639px) {
  .st-bento .grid {
    grid-template-columns: 1fr;
    grid-template-rows: auto;
    grid-template-areas: "intro" "stat" "media" "feat" "note";
  }
}
```

- **Contrast:** #111827 on #ffffff ~17.7:1. Button text #ffffff on #2563eb ~4.9:1.
- **Mistake:** every tile the same size (that is a card grid, not a bento), or sizes with no hierarchy where the hero is not the largest tile. Vary spans on purpose and keep one idea per tile.
