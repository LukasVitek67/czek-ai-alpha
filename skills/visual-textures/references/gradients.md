# Gradients

Six gradient treatments, all generated in code (CSS, SVG data URI, canvas). Blurred photos is the only one that uses a user-provided `<img>`.

## Grainy gradients

Soft multi-stop gradient with a fractal noise grain on top. The grain breaks up 8-bit banding in smooth gradients.

**Fits:** hero backgrounds, cards, large soft colour fields. **Not:** behind dense body text or small UI.

```html
<section class="grainy">
  <div class="grainy-content">
    <h2>Soft light, no bands</h2>
  </div>
</section>
```

```css
.grainy {
  position: relative;
  isolation: isolate;
  min-height: 60vh;
  display: grid;
  place-items: center;
  color: #14122b;
  background:
    radial-gradient(60% 80% at 20% 20%, #ffb199 0%, rgb(255 177 153 / 0) 70%),
    radial-gradient(50% 70% at 80% 30%, #8fd3f4 0%, rgb(143 211 244 / 0) 70%),
    radial-gradient(70% 90% at 50% 100%, #6a5cff 0%, rgb(106 92 255 / 0) 75%),
    linear-gradient(160deg, #fbe7d6 0%, #c7d7ff 55%, #3b2f7a 100%);
}

.grainy::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
  background-size: 180px 180px;
  mix-blend-mode: overlay;
  opacity: 0.14;
}

.grainy-content {
  position: relative;
  padding: 2rem;
  font: 700 clamp(2rem, 6vw, 4.5rem)/1.05 system-ui, sans-serif;
}
```

- **Numbers:** grain tile 180px (rendered once, repeated); `baseFrequency` 0.8–0.9; `numOctaves` 3; opacity 0.1–0.25 (default 0.14). `soft-light` instead of `overlay` gives a gentler, lower-contrast grain.
- **Reduced motion:** nothing moves, no rule needed. If you later animate the grain, add `@media (prefers-reduced-motion: reduce) { .grainy::after { animation: none; } }`.
- **Performance:** the SVG is rasterised once as a background tile, so it is cheap. Do not put an `feTurbulence` filter directly on a full-screen element.
- **Contrast:** measure text against the lightest and darkest stop under it, not the average. Here the dark text sits on the light centre.
- **Mistake:** grain at opacity 0.5+ (reads as dirty paper), or a flat single-stop gradient with no grain, which bands visibly on large screens.

## Stippled gradients

The gradient is drawn as dots: sparse in the light area, dense in the dark area, like a hand-stippled engraving.

**Fits:** editorial hero art, section dividers, illustrations, print-like pages. **Not:** behind text that must be read at small size.

Canvas version. Random points come from a seeded generator, so the picture is the same on every redraw. It is redrawn on resize and sized for `devicePixelRatio`.

```html
<canvas class="stipple" aria-hidden="true"></canvas>
```

```css
.stipple {
  display: block;
  width: 100%;
  height: 360px;
  border-radius: 12px;
}
```

```js
const stipple = document.querySelector('.stipple');
const ctx = stipple.getContext('2d');
const SPACING = 4;                 // CSS px between grid cells: smaller = finer, slower
const PAPER = '#f4efe6';
const INK = '#1b1b2f';

function seeded(seed) {            // mulberry32: same seed = same dots every redraw
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function darkness(nx, ny) {        // 0 = paper, 1 = ink; darkest bottom-right
  const t = Math.min(1, Math.max(0, (nx + ny) / 2));
  return t * t;
}

function drawStipple() {
  const { width, height } = stipple.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  stipple.width = Math.round(width * dpr);
  stipple.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, width, height);
  const rand = seeded(42);
  const r = 0.9;                   // dot radius in CSS px
  ctx.fillStyle = INK;
  ctx.beginPath();
  for (let y = SPACING / 2; y < height; y += SPACING) {
    for (let x = SPACING / 2; x < width; x += SPACING) {
      const px = x + (rand() - 0.5) * SPACING;
      const py = y + (rand() - 0.5) * SPACING;
      if (rand() < darkness(px / width, py / height)) {
        ctx.moveTo(px + r, py);
        ctx.arc(px, py, r, 0, Math.PI * 2);
      }
    }
  }
  ctx.fill();
}

let frame = 0;
drawStipple();
window.addEventListener('resize', () => {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(drawStipple);
});
```

Cheaper CSS approximation: a dot pattern masked by a linear gradient. Dots keep the same spacing, and the mask fades them out toward the light side.

```html
<div class="stipple-css" aria-hidden="true"></div>
```

```css
.stipple-css {
  position: relative;
  height: 360px;
  border-radius: 12px;
  background: #f4efe6;
}

.stipple-css::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image: radial-gradient(circle at center, #1b1b2f 0.9px, transparent 1.2px);
  background-size: 4px 4px;
  -webkit-mask-image: linear-gradient(to bottom right, transparent 0%, #000 100%);
          mask-image: linear-gradient(to bottom right, transparent 0%, #000 100%);
}
```

- **Numbers:** `SPACING` 3–6 px (4 default); dot radius 0.8–1 px; density = darkness². Canvas for ~1,000–2,000 dots per screen is fine; below 3 px spacing on a full screen, it gets slow.
- **Reduced motion:** static, nothing moves.
- **Performance:** draw once per size, not per frame. Build one path and call `fill()` once (as above), not one `fill()` per dot. The CSS version is the cheap one.
- **Contrast:** dots sit under text as noise. Keep body text on the light side or on a solid panel, and measure against the densest dot area.
- **Mistake:** `Math.random()` without a seed (the picture changes on every load), or no `devicePixelRatio` handling (blurry dots on HiDPI screens). Also: the CSS version only fades dot opacity, it does not increase dot count, so it looks lighter than the canvas version, not denser.

## Thermal gradients

Thermal-camera palette (black, purple, red, orange, yellow, white) on soft blobs. Overlapping blobs use `screen` blending, so they add up like heat.

**Fits:** hero backgrounds, abstract illustrations, music or event pages. **Not:** behind body text, forms, or reading areas.

```html
<section class="thermal">
  <div class="thermal-blobs" aria-hidden="true">
    <span class="blob b1"></span>
    <span class="blob b2"></span>
    <span class="blob b3"></span>
  </div>
  <div class="thermal-content">
    <h2>Heat signature</h2>
  </div>
</section>
```

```css
.thermal {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  min-height: 70vh;
  display: grid;
  place-items: center;
  background: #000;
  color: #fff;
}

.thermal-blobs {
  position: absolute;
  inset: 0;
  z-index: -1;
  filter: blur(28px);
}

.blob {
  position: absolute;
  width: 70vmax;
  height: 70vmax;
  border-radius: 50%;
  mix-blend-mode: screen;
  background: radial-gradient(closest-side,
    #fff 0%, #ffe45c 12%, #ff8f1f 26%, #e5301c 42%, #8a1296 62%, #2a0640 80%, rgb(0 0 0 / 0) 100%);
  will-change: transform;
  animation: drift 24s ease-in-out infinite alternate;
}

.b1 { left: -20vmax; top: -25vmax; }
.b2 { right: -25vmax; bottom: -30vmax; width: 60vmax; height: 60vmax; animation-duration: 31s; animation-direction: alternate-reverse; }
.b3 { left: 35%; top: 40%; width: 40vmax; height: 40vmax; opacity: 0.85; animation-duration: 19s; }

@keyframes drift {
  from { transform: translate(0, 0) scale(1); }
  to { transform: translate(6vmax, -4vmax) scale(1.08); }
}

.thermal-content {
  position: relative;
  padding: 2rem;
  font: 800 clamp(2.5rem, 8vw, 6rem)/1 system-ui, sans-serif;
  text-shadow: 0 2px 18px #000;
}

@media (prefers-reduced-motion: reduce) {
  .blob { animation: none; }
}
```

- **Numbers:** 3 blobs (more is costly); blur 24–30px on the wrapper; blob 40–70vmax; drift 19–31 s, shift 4–6vmax; `will-change: transform` only on the blobs.
- **Reduced motion:** drift stops via the media query above; the static blobs still show the palette.
- **Performance:** the blur covers the whole wrapper, so every drift frame repaints it. Keep the blur at 30px or less, keep the blob count at 3, and do not animate the blur itself. On weak devices, drop the blur to 16px or remove the drift.
- **Contrast:** the centre of each blob is white or yellow. Measure white text against the brightest area; the `text-shadow` helps, but keep text off the hot centres or put it in a dark panel.
- **Mistake:** using the palette with a normal blend mode (blobs cover each other instead of adding up), or setting body copy over the hot centres.

## Iridescent shapes

Oil-slick or holographic sheen on a blob: a conic gradient with many hues, a soft white sheen layer, and a slow spin. Hover shifts the hue.

**Fits:** hero accents, logos, buttons, product shapes on dark backgrounds. **Not:** full-width backgrounds, or behind text.

```html
<div class="iridescent-stage">
  <div class="iridescent" aria-hidden="true"></div>
</div>
```

```css
@property --spin {
  syntax: '<angle>';
  inherits: false;
  initial-value: 0deg;
}

.iridescent-stage {
  display: grid;
  place-items: center;
  min-height: 60vh;
  background: #0d0e14;
  overflow: hidden;
}

.iridescent {
  position: relative;
  isolation: isolate;
  width: min(60vmin, 420px);
  aspect-ratio: 1;
  border-radius: 42% 58% 61% 39% / 45% 42% 58% 55%;
  background: conic-gradient(from var(--spin), #ff7ad9, #ffd27a, #7affc4, #7ac8ff, #b57aff, #ff7ad9);
  box-shadow: 0 30px 80px rgb(120 90 255 / 0.25);
  filter: saturate(1.3);
  transition: filter 600ms ease;
  animation: spin 18s linear infinite;
}

.iridescent::before {
  content: "";
  position: absolute;
  inset: 10%;
  border-radius: inherit;
  background: conic-gradient(from 200deg,
    transparent 0deg, rgb(255 255 255 / 0.55) 40deg, transparent 90deg,
    transparent 200deg, rgb(255 255 255 / 0.4) 250deg, transparent 300deg);
  mix-blend-mode: screen;
  filter: blur(18px);
  pointer-events: none;
}

.iridescent:hover {
  filter: saturate(1.3) hue-rotate(70deg);
}

@keyframes spin {
  to { --spin: 360deg; }
}

@media (prefers-reduced-motion: reduce) {
  .iridescent { animation: none; }
}
```

- **Numbers:** conic stops 5–7 hues; spin 18–30 s per turn; sheen blur 14–20px, sheen inset 8–12%; hover hue-rotate 60–90deg over 600ms.
- **Reduced motion:** the spin is removed by the media query (the shape stays static). Hover is a user action, so it stays.
- **Performance:** `@property` spin runs on the main thread, so keep the shape small (under ~420px) and only one or two on screen. Do not animate `filter` in a loop on large areas.
- **Contrast:** the shape is decorative. Put any label on a separate dark panel, not on the shape.
- **Mistake:** a plain rainbow with no dark base and no sheen (reads as a cheap gradient), or a hard-edged blob with no shadow and no blur on the sheen.

## Single-hue landscapes

Layered mountain silhouettes in ONE hue. Each layer gets lighter with distance (atmospheric perspective), so the farthest ridge is palest. Change `--hue` to recolour the whole scene.

**Fits:** hero backgrounds, footers, empty-state illustrations, calm pages. **Not:** where a strong multi-colour brand is needed.

```html
<section class="landscape" style="--hue: 210" aria-hidden="true">
  <svg class="ridges" viewBox="0 0 1440 600" preserveAspectRatio="xMidYMax slice">
    <path class="l0" d="M0 380 C120 300 200 260 300 300 S480 250 600 280 S800 210 920 260 S1180 230 1300 270 S1400 290 1440 270 L1440 600 L0 600 Z"/>
    <path class="l1" d="M0 430 C100 360 220 340 340 380 S560 330 700 370 S960 320 1100 360 S1360 350 1440 330 L1440 600 L0 600 Z"/>
    <path class="l2" d="M0 480 C140 430 260 420 380 460 S620 430 760 470 S1020 440 1160 470 S1380 460 1440 450 L1440 600 L0 600 Z"/>
    <path class="l3" d="M0 520 C160 480 300 490 430 520 S700 500 840 530 S1100 500 1240 520 S1400 510 1440 505 L1440 600 L0 600 Z"/>
    <path class="l4" d="M0 555 C200 530 380 540 520 560 S820 540 960 565 S1240 545 1440 555 L1440 600 L0 600 Z"/>
    <path class="l5" d="M0 580 C240 565 420 575 640 585 S1000 570 1200 585 L1440 580 L1440 600 L0 600 Z"/>
  </svg>
  <div class="landscape-content">
    <h1>Quiet hills</h1>
  </div>
</section>
```

```css
/* Helper: every colour derives from --hue. --t runs 0 (farthest) to 1 (nearest). */
.landscape {
  --hue: 210;
  position: relative;
  min-height: 80vh;
  overflow: hidden;
  padding: clamp(2rem, 8vw, 6rem);
  background: linear-gradient(hsl(var(--hue) 45% 86%), hsl(var(--hue) 55% 96%));
  color: hsl(var(--hue) 40% 14%);
}

.ridges {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 100%;
  height: 70%;
}

.ridges path {
  fill: hsl(var(--hue) calc(30% + 15% * var(--t)) calc(86% - 60% * var(--t)));
}

.ridges .l0 { --t: 0; }
.ridges .l1 { --t: 0.2; }
.ridges .l2 { --t: 0.4; }
.ridges .l3 { --t: 0.6; }
.ridges .l4 { --t: 0.8; }
.ridges .l5 { --t: 1; }

.landscape-content {
  position: relative;
  font: 700 clamp(2.5rem, 7vw, 5rem)/1.05 system-ui, sans-serif;
}
```

- **Numbers:** 6 layers; lightness 86% (farthest) to 26% (nearest), 60 points of range; saturation 30% to 45%; sky 86% to 96%; ridge box 70% of section height.
- **Reduced motion:** static, nothing moves. If you add parallax, put it behind `prefers-reduced-motion: no-preference`.
- **Performance:** one inline SVG of six paths is cheap. Use the same SVG at every size; do not rasterise it to PNG.
- **Contrast:** the text sits on the sky and the palest ridge. Measure dark text against the palest ridge (the lightest colour under the text), not the sky average.
- **Dark theme:** invert the mapping (farthest darkest, nearest lightest) and use a light text colour. Do not just reuse the light values.
- **Mistake:** making the nearest layer the lightest (the scene flattens), or raising saturation on the far layers, which pushes them forward and breaks the depth.

## Blurred photos

A user photo used as a soft background: the same image scaled up, blurred, and placed behind content. Optional progressive blur fades the blur in from the bottom edge.

**Fits:** hero sections, profile or event headers, any page with one good photo. **Not:** where the photo must be seen clearly, or behind body text without a scrim.

```html
<section class="photo-hero">
  <div class="photo-bg" aria-hidden="true">
    <img src="photo-32.jpg" alt="">
  </div>
  <div class="photo-content">
    <h1>Summer in the hills</h1>
  </div>
</section>
```

```css
.photo-hero {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  min-height: 70vh;
  display: grid;
  place-items: center;
  color: #fff;
}

.photo-bg {
  position: absolute;
  inset: -10%;
  z-index: -1;
}

.photo-bg img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: blur(40px) saturate(1.2);
}

.photo-content {
  position: relative;
  padding: 2rem;
  text-shadow: 0 1px 12px rgb(0 0 0 / 0.5);
}
```

Progressive blur variant: add this layer inside the same `.photo-hero`, before `.photo-content`. It blurs the bottom of the image more than the top, using a backdrop blur with a mask.

```html
<div class="photo-progressive" aria-hidden="true"></div>
```

```css
.photo-progressive {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 40%;
  z-index: 0;
  pointer-events: none;
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  mask-image: linear-gradient(to top, #000 0%, rgb(0 0 0 / 0.6) 40%, transparent 100%);
  -webkit-mask-image: linear-gradient(to top, #000 0%, rgb(0 0 0 / 0.6) 40%, transparent 100%);
}
```

- **Numbers:** blur 24–40px on the background image; `saturate(1.2)`; `inset: -10%` (keep it at least as large as the blur radius, or the blurred edges go transparent; for a short hero use `-60px`); progressive layer height 30–50%, backdrop blur 16–32px.
- **LQIP:** blur hides detail, so the background needs only a tiny file: resize the photo to 32–48px wide and save it as JPEG. It decodes instantly and looks the same after blur. For a sharp photo elsewhere on the page, show the tiny version first and swap `src` to the full file on `load`.
- **Reduced motion:** static, nothing moves. If you add parallax on scroll, disable it under `prefers-reduced-motion: reduce`.
- **Performance:** a full-resolution photo blurred at 40px repaints expensively. Use the tiny file (above). Do not stack several `backdrop-filter` layers over scrolling content.
- **Contrast:** measure white text against the brightest area of the blurred image; blur averages colour, so bright spots stay bright. Add a scrim `rgb(0 0 0 / 0.35)` over the background if the text fails 4.5:1.
- **Mistake:** `inset: 0` on the blurred image, which shows a soft transparent border at the edges. Also: blurring the full 4000px original (slow on mobile), or hiding the image completely (then it is just a flat colour).
