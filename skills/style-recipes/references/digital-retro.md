# Digital and retro styles

Six scoped recipes (Claymorphism, Cybercore, Y2K, Pixel Art, Synthwave, Cyberpunk) with tokens, a working demo section, contrast figures, and the most common failure of each.

## Claymorphism
Soft, inflated pastel blocks with big rounded corners and puffy, toy-like depth created by paired inner and outer shadows.
**Fits:** landing-page feature cards, onboarding flows, kids' or family education apps, friendly SaaS settings panels, playful product pricing blocks.
**Not:** dense data tables, dashboards with many small controls, and accessibility-critical forms where low-contrast pastel borders hide field boundaries.
**Signature traits:**
- Inflated surfaces: radius 28-40px, large padding, no hard edges.
- Double shadow: a light inset highlight top-left, a darker inset shade bottom-right, plus one soft outer drop shadow.
- Pastel palette: one lavender or peach background, white or near-white surfaces, one saturated accent for actions.
- Rounded, chunky type: a geometric rounded display face with a friendly sans body.
- Press feedback: buttons lift slightly on hover and sink on click, with no glow.
**Tokens:**
- background: #F4EFFF
- surface: #FFFFFF
- text: #2D2A4A
- muted text: #5E5A7A
- accent: #6D4AFF
- radius: 28px cards, 999px buttons
- border: none (shape comes from shadow)
- shadow: inset -10px -10px 20px rgba(109,74,255,.10), inset 10px 10px 20px #FFFFFF, 14px 18px 30px rgba(60,40,120,.15)
- display font: "Fredoka", "Trebuchet MS", sans-serif
- body font: "Nunito", system-ui, sans-serif
- spacing feel: generous, 24-32px gaps, roomy padding

```html
<section class="st-clay">
  <h2>Soft and squishy</h2>
  <p>Rounded pastel blocks with puffy depth, built for friendly first-run screens.</p>
  <button class="btn">Get started</button>
  <div class="card">Soft card: inflated, pastel, easy to tap.</div>
</section>
```

```css
.st-clay {
  background: #F4EFFF;
  color: #2D2A4A;
  font-family: "Nunito", system-ui, sans-serif;
  font-size: 1.0625rem;
  line-height: 1.6;
  padding: 3rem 2rem;
  border-radius: 40px;
}
.st-clay h2 {
  font-family: "Fredoka", "Trebuchet MS", sans-serif;
  font-size: clamp(1.75rem, 4vw, 2.5rem);
  margin: 0 0 .5rem;
}
.st-clay p { margin: 0 0 1.5rem; max-width: 52ch; }
.st-clay .btn {
  font: inherit;
  font-weight: 700;
  padding: .9rem 1.8rem;
  border: 0;
  border-radius: 999px;
  background: #6D4AFF;
  color: #FFFFFF;
  box-shadow: inset -6px -6px 12px rgba(20,0,90,.35), inset 6px 6px 12px rgba(255,255,255,.35), 8px 10px 20px rgba(109,74,255,.35);
  cursor: pointer;
  transition: transform .2s ease;
}
.st-clay .btn:hover { transform: translateY(-2px); }
.st-clay .btn:focus-visible { outline: 4px solid #2D2A4A; outline-offset: 4px; }
.st-clay .card {
  margin-top: 2rem;
  padding: 1.5rem;
  max-width: 320px;
  border-radius: 28px;
  background: #FFFFFF;
  box-shadow: inset -10px -10px 20px rgba(109,74,255,.10), inset 10px 10px 20px #FFFFFF, 14px 18px 30px rgba(60,40,120,.15);
}
@media (prefers-reduced-motion: reduce) {
  .st-clay .btn { transition: none; }
}
```

**Contrast:** text #2D2A4A on #F4EFFF = 11.8:1; button text #FFFFFF on #6D4AFF = 5.2:1.
**Mistake:** every element gets the same heavy shadow and the whole page turns grey-lilac plastic. Use the double shadow on 1-2 hero objects only, keep the page background flat, and keep the text dark.

## Cybercore
Dark, grid-backed, terminal-like interface with monospace type, hairline grid lines, uppercase labels, and one bright phosphor-green accent used sparingly.
**Fits:** developer tools landing pages, security or infrastructure product sites, hacker-themed game or event pages, technical changelogs.
**Not:** long reading content (monospace fatigues the eye), elder-facing or accessibility-critical forms, and brands that need a warm or soft tone.
**Signature traits:**
- Grid background: 1px lines at 6% opacity on a near-black field.
- Monospace everywhere, uppercase headings, wide letter-spacing on labels.
- Square geometry: radius 0, 1px borders in the accent colour.
- A single chromatic-aberration offset on the heading only (magenta and cyan shadow).
- Angled cut-corner card (clip-path) used as a data panel.
**Tokens:**
- background: #070A09
- surface: rgba(0,255,156,.04) over the background
- text: #B9FFCB
- muted text: #7FB89A
- accent: #00FF9C
- radius: 0
- border: 1px solid #00FF9C
- shadow: 0 0 14px rgba(0,255,156,.45) on the primary button only
- display font: "Share Tech Mono", monospace
- body font: "IBM Plex Mono", ui-monospace, monospace
- spacing feel: tight grid, 8px rhythm, dense but aligned

```html
<section class="st-cybercore">
  <h2>System online</h2>
  <p>Monitoring every node. Logs stream in real time, nothing is hidden.</p>
  <button class="btn">Run scan</button>
  <div class="card">NODE-07 :: status OK :: latency 12ms</div>
</section>
```

```css
.st-cybercore {
  background-color: #070A09;
  background-image:
    linear-gradient(rgba(0,255,156,.06) 1px, transparent 1px),
    linear-gradient(90deg, rgba(0,255,156,.06) 1px, transparent 1px);
  background-size: 24px 24px;
  color: #B9FFCB;
  font-family: "IBM Plex Mono", ui-monospace, monospace;
  font-size: 1rem;
  line-height: 1.6;
  padding: 3rem 2rem;
}
.st-cybercore h2 {
  font-family: "Share Tech Mono", monospace;
  font-weight: 400;
  font-size: clamp(1.75rem, 4vw, 2.5rem);
  text-transform: uppercase;
  letter-spacing: .04em;
  margin: 0 0 .5rem;
  text-shadow: 2px 0 #FF2A6D, -2px 0 #00E5FF;
}
.st-cybercore p { margin: 0 0 1.5rem; max-width: 56ch; }
.st-cybercore .btn {
  font: inherit;
  font-weight: 700;
  text-transform: uppercase;
  padding: .8rem 1.4rem;
  border: 1px solid #00FF9C;
  border-radius: 0;
  background: #00FF9C;
  color: #070A09;
  box-shadow: 0 0 14px rgba(0,255,156,.45);
  cursor: pointer;
  transition: background-color .15s ease;
}
.st-cybercore .btn:hover { background: #B9FFCB; }
.st-cybercore .btn:focus-visible { outline: 2px dashed #FF2A6D; outline-offset: 3px; }
.st-cybercore .card {
  margin-top: 2rem;
  max-width: 360px;
  padding: 1rem 1.25rem;
  border: 1px solid #00FF9C;
  background: rgba(0,255,156,.04);
  clip-path: polygon(0 0, 100% 0, 100% 80%, 92% 100%, 0 100%);
}
@media (prefers-reduced-motion: reduce) {
  .st-cybercore .btn { transition: none; }
}
```

**Contrast:** text #B9FFCB on #070A09 = 17.3:1; button text #070A09 on #00FF9C = 14.9:1.
**Mistake:** glitch effects and neon glow on every line, so nothing reads. Keep glow on the one primary button, put the chromatic offset on the heading only, and keep body text flat and bright.

## Y2K Aesthetic
Late-1990s/early-2000s optimism: glossy silver and chrome gradients, bubbly rounded shapes, pill buttons, and candy pink plus sky blue accents on a pale silver field.
**Fits:** retro-themed fashion or music sites, nostalgia campaigns, playful consumer apps, event or festival pages with a throwback theme.
**Not:** serious finance, medical, or government UI, and any text placed on mid-tone chrome where contrast drops.
**Signature traits:**
- Chrome: one glossy silver gradient with hard white highlight bands, used on a single object.
- Bubbly geometry: 24px card radius, 999px pill buttons, thick white borders.
- Candy accent: bubblegum pink for actions, dark navy for all text.
- Glossy 3D edge: a 4px solid darker pink "lip" under the button.
- Optional light sparkle or star glyphs drawn as inline SVG data URIs only.
**Tokens:**
- background: #E9EEF5 (page gradient #F7FAFF to #C9D3E3)
- surface: chrome gradient #FFFFFF, #C4CEDF, #8E9BB5, #E3E9F4
- text: #1B1F3B
- muted text: #4A5170
- accent: #FF4FA3
- radius: 24px cards, 999px buttons
- border: 2px solid #FFFFFF
- shadow: 0 10px 24px rgba(27,31,59,.25) on cards, 0 4px 0 #B0267A on buttons
- display font: "Audiowide", "Arial Black", sans-serif
- body font: "Varela Round", system-ui, sans-serif
- spacing feel: airy, 24px rhythm, rounded containers

```html
<section class="st-y2k">
  <h2>Hello, 2000</h2>
  <p>Shiny silver, bubble corners and candy pink. Pick a vibe and go.</p>
  <button class="btn">Launch</button>
  <div class="card">Chrome badge: new drop, limited run</div>
</section>
```

```css
.st-y2k {
  background: linear-gradient(180deg, #F7FAFF 0%, #E9EEF5 45%, #C9D3E3 100%);
  color: #1B1F3B;
  font-family: "Varela Round", system-ui, sans-serif;
  font-size: 1rem;
  line-height: 1.6;
  padding: 3rem 2rem;
  border-radius: 32px;
}
.st-y2k h2 {
  font-family: "Audiowide", "Arial Black", sans-serif;
  font-weight: 400;
  font-size: clamp(1.75rem, 4vw, 2.5rem);
  margin: 0 0 .5rem;
}
.st-y2k p { margin: 0 0 1.5rem; max-width: 52ch; }
.st-y2k .btn {
  font: inherit;
  font-weight: 700;
  padding: .85rem 1.6rem;
  border: 2px solid #FFFFFF;
  border-radius: 999px;
  background: #FF4FA3;
  color: #1B1F3B;
  box-shadow: 0 4px 0 #B0267A, 0 8px 16px rgba(255,79,163,.35);
  cursor: pointer;
  transition: transform .15s ease;
}
.st-y2k .btn:hover { transform: translateY(-2px); }
.st-y2k .btn:focus-visible { outline: 3px solid #1B1F3B; outline-offset: 3px; }
.st-y2k .card {
  margin-top: 2rem;
  max-width: 300px;
  padding: 1.25rem 1.5rem;
  border: 2px solid #FFFFFF;
  border-radius: 24px;
  background: linear-gradient(135deg, #FFFFFF 0%, #C4CEDF 40%, #8E9BB5 55%, #E3E9F4 100%);
  box-shadow: inset 0 2px 0 #FFFFFF, 0 10px 24px rgba(27,31,59,.25);
  color: #1B1F3B;
  font-weight: 600;
}
@media (prefers-reduced-motion: reduce) {
  .st-y2k .btn { transition: none; }
}
```

**Contrast:** text #1B1F3B on #E9EEF5 = 13.8:1 (lowest point on the gradient stays above 10:1); button text #1B1F3B on #FF4FA3 = 5.3:1.
**Mistake:** chrome gradient on the headline and body, so the text looks melted and fails contrast. Put chrome on one object (badge, button rim, card), keep headings solid navy, and use real pink only for actions.

## Pixel Art
Retro 8/16-bit game aesthetic: hard square pixels, blocky pixel-font headings, stepped borders built from box-shadow, and a limited palette on a warm cream background.
**Fits:** indie game landing pages, retro arcade or gaming community sites, nostalgic portfolio pieces, playful event or quiz pages.
**Not:** long-form articles, dense tables, and forms where small pixel fonts or hard edges reduce legibility.
**Signature traits:**
- Crisp edges: image-rendering pixelated on the section, zero border-radius everywhere.
- Pixel borders: 4px solid outlines made with stacked box-shadows, including corners.
- Pixel font for headings only (Press Start 2P), readable sans for body.
- Limited palette: cream, navy ink, one blue action colour, one warm accent.
- Press feedback: buttons jump 2px on hover, like a physical key.
**Tokens:**
- background: #FFF5D6
- surface: #FFFFFF with a 4px checker dither
- text: #1A1A2E
- muted text: #5B4B3A
- accent: #1F5FAD
- radius: 0
- border: 4px solid #1A1A2E (built from box-shadow)
- shadow: 0 0 0 4px #1A1A2E, 8px 8px 0 4px #1A1A2E on cards
- display font: "Press Start 2P", monospace
- body font: "Nunito", system-ui, sans-serif
- spacing feel: 8px grid, multiples of 8px everywhere

```html
<section class="st-pixel">
  <h2>Level 1: Start</h2>
  <p>Press the button to load the first stage. Every block is a pixel.</p>
  <button class="btn">Press start</button>
  <div class="card">High score: 00042500</div>
</section>
```

```css
.st-pixel {
  background: #FFF5D6;
  color: #1A1A2E;
  font-family: "Nunito", system-ui, sans-serif;
  font-size: 1.0625rem;
  line-height: 1.6;
  padding: 3rem 2rem;
  image-rendering: pixelated;
}
.st-pixel h2 {
  font-family: "Press Start 2P", monospace;
  font-weight: 400;
  font-size: 1.5rem;
  line-height: 1.5;
  margin: 0 0 1rem;
}
.st-pixel p { margin: 0 0 1.5rem; max-width: 52ch; }
.st-pixel .btn {
  font: inherit;
  font-weight: 700;
  padding: .75rem 1.5rem;
  border: 0;
  border-radius: 0;
  background: #1F5FAD;
  color: #FFFFFF;
  box-shadow: 0 0 0 4px #1A1A2E, 6px 6px 0 4px #1A1A2E;
  cursor: pointer;
  transition: transform .05s steps(2);
}
.st-pixel .btn:hover { transform: translate(-2px, -2px); }
.st-pixel .btn:focus-visible { outline: 4px solid #FF9F1C; outline-offset: 8px; }
.st-pixel .card {
  margin-top: 2rem;
  max-width: 300px;
  padding: 1rem 1.25rem;
  background-color: #FFFFFF;
  background-image: linear-gradient(45deg, #F0E2B6 25%, transparent 25%), linear-gradient(-45deg, #F0E2B6 25%, transparent 25%);
  background-size: 8px 8px;
  box-shadow: 0 0 0 4px #1A1A2E, 8px 8px 0 4px #1A1A2E;
}
@media (prefers-reduced-motion: reduce) {
  .st-pixel .btn { transition: none; }
}
```

**Contrast:** text #1A1A2E on #FFF5D6 = 15.7:1; button text #FFFFFF on #1F5FAD = 6.4:1.
**Mistake:** rounded corners, blurred shadows and anti-aliased fonts mixed into pixel art, which makes it look like a filter over a normal site. Use square geometry only, pixel font for headings only, and borders from hard box-shadows.

## Synthwave
80s retro-future night scene: deep purple-black field, a striped sunset sun, and a magenta and cyan perspective grid floor with neon lines.
**Fits:** music or media landing pages, retro gaming launches, synth or audio plugin sites, event and album pages with a night theme.
**Not:** text-heavy documentation or checkout flows, and any page needing high contrast on busy background art, since grid lines run under content.
**Signature traits:**
- Sunset sun: a gradient disc from yellow to magenta, placed off-centre behind content.
- Perspective grid floor: cyan lines tilted with a 3D transform along the bottom edge.
- Neon heading: magenta text with a soft glow (headings only).
- Dark violet field with a subtle gradient, never flat black.
- Slow grid scroll animation, disabled under reduced motion.
**Tokens:**
- background: #140A24
- surface: rgba(20,10,36,.85)
- text: #F4E8FF
- muted text: #B9A3D9
- accent: #FF2E9A (secondary #2EE6FF)
- radius: 4px
- border: 1px solid #2EE6FF
- shadow: 0 0 18px rgba(46,230,255,.35) on card, 0 0 16px rgba(255,46,154,.5) on button
- display font: "Orbitron", sans-serif
- body font: "Exo 2", system-ui, sans-serif
- spacing feel: spacious, 32px section gaps

```html
<section class="st-synthwave">
  <h2>Night drive</h2>
  <p>Neon sun, endless grid, one more track before dawn.</p>
  <button class="btn">Play the album</button>
  <div class="card">Now playing: Track 04, Chrome Sunset</div>
</section>
```

```css
.st-synthwave {
  position: relative;
  overflow: hidden;
  background: linear-gradient(180deg, #140A24 0%, #1E0B36 100%);
  color: #F4E8FF;
  font-family: "Exo 2", system-ui, sans-serif;
  font-size: 1.0625rem;
  line-height: 1.6;
  padding: 3rem 2rem 14rem;
  border-radius: 4px;
}
.st-synthwave::before {
  content: "";
  position: absolute;
  right: 8%;
  top: 1.5rem;
  width: 200px;
  height: 200px;
  border-radius: 50%;
  background: linear-gradient(180deg, #FFE066 0%, #FF2E9A 60%, #7A1A6E 100%);
  opacity: .9;
}
/* narrow screens: the sun ends up behind the text → smaller and dimmed (white text stays ≥ 7:1 over it) */
@media (max-width: 760px) { .st-synthwave::before { width: 140px; height: 140px; opacity: .35; } }
.st-synthwave::after {
  content: "";
  position: absolute;
  left: -50%;
  right: -50%;
  bottom: 0;
  height: 45%;
  background-image: linear-gradient(rgba(46,230,255,.5) 1px, transparent 1px), linear-gradient(90deg, rgba(46,230,255,.5) 1px, transparent 1px);
  background-size: 48px 48px;
  transform: perspective(300px) rotateX(60deg);
  transform-origin: bottom;
  animation: st-synthwave-scroll 2s linear infinite;
}
@keyframes st-synthwave-scroll {
  from { background-position: 0 0; }
  to { background-position: 0 48px; }
}
.st-synthwave > * { position: relative; z-index: 1; }
.st-synthwave h2 {
  font-family: "Orbitron", sans-serif;
  font-weight: 700;
  font-size: clamp(1.75rem, 4vw, 2.5rem);
  color: #FF2E9A;
  text-shadow: 0 0 12px rgba(255,46,154,.7);
  margin: 0 0 .5rem;
}
.st-synthwave p { margin: 0 0 1.5rem; max-width: 52ch; }
.st-synthwave .btn {
  font: inherit;
  font-weight: 700;
  padding: .85rem 1.6rem;
  border: 0;
  border-radius: 4px;
  background: #FF2E9A;
  color: #140A24;
  box-shadow: 0 0 16px rgba(255,46,154,.5);
  cursor: pointer;
}
.st-synthwave .btn:focus-visible { outline: 2px solid #2EE6FF; outline-offset: 3px; }
.st-synthwave .card {
  margin-top: 2rem;
  max-width: 340px;
  padding: 1rem 1.25rem;
  background: rgba(20,10,36,.85);
  border: 1px solid #2EE6FF;
  box-shadow: 0 0 18px rgba(46,230,255,.35);
}
@media (prefers-reduced-motion: reduce) {
  .st-synthwave::after { animation: none; }
}
```

**Contrast:** text #F4E8FF on #140A24 = 16.2:1; button text #140A24 on #FF2E9A = 5.6:1 (heading #FF2E9A on #140A24 also 5.6:1).
**Mistake:** the sunset gradient or neon glow behind body paragraphs, so text blurs into the colour. Keep the sun as a shape off the text column, keep the grid under the bottom edge only, and keep body text on solid dark.

## Cyberpunk
Dark night-city interface: near-black base, high-contrast yellow, cyan, and magenta accents, hard angled corners cut with clip-path, and bold condensed uppercase type.
**Fits:** gaming and esports launches, sci-fi product pages, hardware or tech-gadget marketing, tournament and event sites.
**Not:** health, education or government content that needs calm tone, and long forms where clipped corners and bright accents slow reading.
**Signature traits:**
- Yellow as the primary accent, cyan and magenta as secondary highlights.
- Angled cut corners via clip-path on buttons and cards (not on text blocks).
- Condensed, bold uppercase headings with a thick coloured left bar.
- Near-black base with white body text for full readability.
- Accent colour swap on hover and focus, no glow.
**Tokens:**
- background: #0B0B12
- surface: #14141F
- text: #F5F7FA
- muted text: #9AA3B5
- accent: #FCEE09 (secondary #00F0FF, magenta #FF2A6D)
- radius: 0
- border: 4px solid #00F0FF on card left edge only
- shadow: none (clip-path and colour do the work)
- display font: "Chakra Petch", sans-serif
- body font: "Rajdhani", "Segoe UI", sans-serif
- spacing feel: compact but clear, 24px blocks, bold separation

```html
<section class="st-cyberpunk">
  <h2>Night city</h2>
  <p>Chrome towers, neon rain, and one job left before sunrise.</p>
  <button class="btn">Accept the job</button>
  <div class="card">Contract 0427: payout 8,000 credits</div>
</section>
```

```css
.st-cyberpunk {
  background: #0B0B12;
  color: #F5F7FA;
  font-family: "Rajdhani", "Segoe UI", sans-serif;
  font-size: 1.125rem;
  line-height: 1.6;
  padding: 3rem 2rem;
}
.st-cyberpunk h2 {
  font-family: "Chakra Petch", sans-serif;
  font-weight: 700;
  font-size: clamp(1.75rem, 4vw, 2.5rem);
  text-transform: uppercase;
  color: #FCEE09;
  border-left: 6px solid #FF2A6D;
  padding-left: .5rem;
  margin: 0 0 .75rem;
}
.st-cyberpunk p { margin: 0 0 1.5rem; max-width: 56ch; }
.st-cyberpunk .btn {
  font: inherit;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: .06em;
  padding: .85rem 1.8rem;
  border: 0;
  border-radius: 0;
  background: #FCEE09;
  color: #0B0B12;
  clip-path: polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px);
  cursor: pointer;
  transition: background-color .15s ease;
}
.st-cyberpunk .btn:hover { background: #00F0FF; }
.st-cyberpunk .btn:focus-visible { background: #FF2A6D; color: #0B0B12; }
.st-cyberpunk .card {
  margin-top: 2rem;
  max-width: 340px;
  padding: 1.25rem 1.5rem;
  background: #14141F;
  color: #F5F7FA;
  border-left: 4px solid #00F0FF;
  clip-path: polygon(0 0, calc(100% - 20px) 0, 100% 20px, 100% 100%, 20px 100%, 0 calc(100% - 20px));
}
@media (prefers-reduced-motion: reduce) {
  .st-cyberpunk .btn { transition: none; }
}
```

**Contrast:** text #F5F7FA on #0B0B12 = 18.3:1; button text #0B0B12 on #FCEE09 = 16.2:1 (focus state #0B0B12 on #FF2A6D = 5.4:1).
**Mistake:** clip-path cut corners on every block and yellow body copy, which looks like a costume. Clip only buttons and cards, keep paragraphs white, and use yellow for the single primary action and heading.
