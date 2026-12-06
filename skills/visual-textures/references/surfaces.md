# Surfaces

Seven procedural surfaces (felt, paper, graphite, grass, water, clouds, fluted glass). No image files, no libraries: CSS, SVG filters in data URIs, and canvas.

## Felt texture

Soft fibrous fabric, low contrast, slightly fuzzy.

**Fits:** cards, pinboards, hero backgrounds, notice panels. **Not:** behind dense body text or form fields.

```html
<section class="felt">
  <h2>Notes</h2>
  <p>Pinned to the board.</p>
</section>
```

```css
.felt { position: relative; isolation: isolate; padding: 32px; color: #1f1b16; background-color: #d9d1c3; }
.felt::before { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; opacity: 0.5;
  background-image: url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='f' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch' seed='4'/><feColorMatrix values='0 0 0 0 0.25  0 0 0 0 0.2  0 0 0 0 0.15  0 0 0 0.6 0'/><feGaussianBlur stdDeviation='0.6'/></filter><rect width='220' height='220' filter='url(%23f)'/></svg>");
  background-size: 220px 220px; }
```

- Numbers: `baseFrequency` 0.65 (fibre scale ~1-2px), 3 octaves, alpha 0.6, element opacity 0.5 (effective ~0.15).
- Performance: static 220px tile, cheap. Do not animate it.
- Contrast: #1f1b16 on #d9d1c3 is ~12:1; the fibres do not reduce it.
- **Mistake:** raising `opacity` to 1 or using a dark base colour turns felt into dirty noise behind text.

## Paper texture

Warm off-white with fine grain and faint horizontal fibres. Works under text.

**Fits:** article pages, letters, menus, cards that should feel printed. **Not:** dark mode without a new base colour.

```html
<article class="paper">
  <h2>Menu</h2>
  <p>Soup of the day, 4.50.</p>
</article>
```

```css
.paper { padding: 40px; color: #2a2118; background-color: #f6f1e4;
  background-image:
    url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='260' height='260'><filter id='g' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch' seed='2'/><feColorMatrix values='0 0 0 0 0.35  0 0 0 0 0.28  0 0 0 0 0.18  0 0 0 0.14 0'/></filter><rect width='260' height='260' filter='url(%23g)'/></svg>"),
    url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'><filter id='f' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='0.005 0.13' numOctaves='2' stitchTiles='stitch' seed='7'/><feColorMatrix values='0 0 0 0 0.4  0 0 0 0 0.33  0 0 0 0 0.25  0 0 0 0.12 0'/></filter><rect width='400' height='400' filter='url(%23f)'/></svg>");
  background-size: 260px 260px, 400px 400px; }
```

- Numbers: grain `baseFrequency` 0.9, alpha 0.14 (effective ~0.07, inside 0.04-0.15); fibres `baseFrequency` 0.005 0.13 (stretched, horizontal; 0.005 × 400 px = exactly 2 periods, so the tile repeats without a seam), alpha 0.12.
- Performance: two static tiles, cheap.
- Contrast: #2a2118 on #f6f1e4 is ~14:1; grain is too faint to matter.
- **Mistake:** pure white base with grain alpha above 0.2 makes text look smudged; fibres above 0.2 read as scratches.

## Speckled graphite

Dark grey with fine light and dark speckles, like granite or terrazzo.

**Fits:** hero bands, footers, dark feature cards, stone-like headers. **Not:** under small body text or long reading areas.

```html
<div class="graphite">
  <h2>Basalt</h2>
</div>
```

```css
.graphite { min-height: 240px; padding: 32px; color: #f2f2f0; background-color: #2b2d31;
  background-image:
    url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='l' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch' seed='11'/><feColorMatrix values='0 0 0 0 0.93  0 0 0 0 0.93  0 0 0 0 0.9  9 0 0 0 -5.6'/></filter><rect width='180' height='180' filter='url(%23l)'/></svg>"),
    url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='130' height='130'><filter id='d' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch' seed='5'/><feColorMatrix values='0 0 0 0 0.05  0 0 0 0 0.05  0 0 0 0 0.06  9 0 0 0 -5.6'/></filter><rect width='130' height='130' filter='url(%23d)'/></svg>");
  background-size: 180px 180px, 130px 130px; }
```

- Numbers: light speckles `baseFrequency` 0.9 (1-2px dots), threshold at noise ~0.62 (slope 9), tile 180px; dark speckles on a second 130px tile with different seed.
- Performance: static, two small tiles.
- Contrast: #f2f2f0 on #2b2d31 is ~13:1; light speckles sit near the text colour, so keep text 16px+ and avoid dense speckle areas behind it.
- **Mistake:** too many speckles (over ~20% coverage) reads as snow or dirt, not stone. Lower the threshold only in small steps.

## Grass texture

Many thin, slightly leaning green blades, drawn once on a canvas.

**Fits:** outdoor hero sections, lawn-style dividers, playful landing areas. **Not:** under body text; put text in a solid panel.

```html
<section class="grass">
  <canvas aria-hidden="true"></canvas>
  <div class="grass-body">
    <h2>Meadow</h2>
  </div>
</section>
```

```css
.grass { position: relative; overflow: hidden; min-height: 320px;
  background: linear-gradient(#7fb05a 0%, #3f7a2a 60%, #24501a 100%); }
.grass canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.grass-body { position: relative; padding: 32px; color: #fff; }
.grass-body h2 { display: inline-block; margin: 0; padding: 10px 14px; border-radius: 8px; background: rgb(24 52 20 / 0.85); }  /* white on this ≈ 11:1 */
```

```js
(() => {
  const canvas = document.querySelector('.grass canvas');
  const host = canvas.parentElement;
  const ctx = canvas.getContext('2d');

  // mulberry32: the same seed gives the same field on every redraw
  const rng = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const draw = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const rand = rng(42);
    const count = Math.min(9000, Math.round((w * h) / 90));
    const blades = [];
    for (let i = 0; i < count; i++) {
      const y = h * (0.1 + rand() * 0.95); // lower on screen = closer = taller
      const len = 12 + (y / h) * 44 + rand() * 14;
      blades.push({
        x: rand() * w,
        y,
        len,
        lean: (rand() - 0.5) * 0.9,
        width: 0.8 + rand() * 1.4,
        hue: 92 + rand() * 46,
        sat: 40 + rand() * 30,
        light: 20 + rand() * 30
      });
    }
    blades.sort((a, b) => a.y - b.y); // far first, near last

    ctx.lineCap = 'round';
    for (const b of blades) {
      ctx.lineWidth = b.width;
      ctx.strokeStyle = `hsl(${b.hue} ${b.sat}% ${b.light}%)`;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.quadraticCurveTo(b.x, b.y - b.len * 0.55, b.x + Math.sin(b.lean) * b.len, b.y - Math.cos(b.lean) * b.len);
      ctx.stroke();
    }
  };

  new ResizeObserver(draw).observe(host);
})();
```

- Numbers: about 1 blade per 90 px^2, capped at 9000; blade length 12-70px grows toward the bottom; width 0.8-2.2px.
- Performance: draws once per resize, not per frame. During a long resize drag it redraws often; debounce with `requestAnimationFrame` if it stutters. Do not use for full-viewport areas on low-end mobile.
- Static: nothing moves, so no reduced-motion rule is needed.
- Contrast: white text straight on the grass is only ~2.5:1 at the light top, so the heading sits on a dark green panel (rgb(24 52 20 / 0.85), ≈ 11:1); do the same for any other text.
- **Mistake:** drawing blades with `Math.random()` redraws a different field on every resize; the seeded `rng` keeps it stable.

## Water ripples

A slow wavy distortion over a lake-like gradient. Text stays outside the filtered layer.

**Fits:** water or sea section backgrounds, calm hero bands. **Not:** full-screen areas, or any area where the text itself must stay straight.

```html
<svg width="0" height="0" aria-hidden="true" style="position:absolute">
  <filter id="ripple">
    <feTurbulence id="rippleNoise" type="fractalNoise" baseFrequency="0.012 0.036" numOctaves="2" seed="7" result="noise"/>
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="18" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
</svg>
<section class="water">
  <div class="water-layer" aria-hidden="true"></div>
  <div class="water-content">
    <h2>Lake</h2>
    <p>Still water, moving light.</p>
  </div>
</section>
```

```css
.water { position: relative; isolation: isolate; overflow: hidden; min-height: 280px; color: #f4fbff; background: #0b4f6c; }
.water-layer { position: absolute; inset: -20px; z-index: -1; pointer-events: none; filter: url(#ripple);
  background:
    repeating-linear-gradient(180deg, rgb(255 255 255 / 0.16) 0 1.5px, transparent 1.5px 14px),   /* horizontal light bands = reflections; the filter bends them into ripples */
    linear-gradient(#1b7ca3, #0b4f6c); }
.water-content { position: relative; padding: 32px; }
```

```js
(() => {
  const area = document.querySelector('.water');
  const noise = document.getElementById('rippleNoise');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let frameId = 0;
  let startedAt = 0;
  let visible = false;

  const tick = (now) => {
    const t = (now - startedAt) / 1000;
    const f = 0.012 + Math.sin(t * 0.4) * 0.003; // slow drift of the wave scale
    noise.setAttribute('baseFrequency', `${f.toFixed(4)} ${(f * 3).toFixed(4)}`);
    frameId = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(frameId);
    frameId = 0;
  };
  const start = () => {
    if (frameId || still.matches || !visible) return;
    startedAt = performance.now();
    frameId = requestAnimationFrame(tick);
  };

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) start(); else stop();
  }).observe(area);
  still.addEventListener('change', () => (still.matches ? stop() : start()));
})();
```

- Numbers: base `baseFrequency` 0.012 0.036 (wave scale), `scale` 18 (max shift 9px, hence the -20px layer inset), drift +/-0.003 over ~16 s.
- Reduced motion: the ripple is still static at the HTML value when `prefers-reduced-motion: reduce` matches; the rAF loop never starts.
- Performance: the filter re-runs on the layer every frame while visible. Keep the section under ~320px high and never filter full-screen areas. If it stutters, lower the tick rate.
- Contrast: #f4fbff on the light band (#1b7ca3) is ~4.9:1; keep body text on the darker lower part or in a solid panel.
- **Mistake:** putting text inside `.water-layer` makes the letters wobble. Keep text in `.water-content`.

## Cloud sky

Soft white clouds drifting over a blue gradient. Noise is mapped to alpha, so only the dense parts become clouds.

**Fits:** hero skies, weather or travel headers, calm backgrounds. **Not:** behind body text on the light lower part.

```html
<section class="sky">
  <h2 class="sky-title">Clear by noon</h2>
</section>
```

```css
.sky { position: relative; isolation: isolate; overflow: hidden; min-height: 360px; padding: 32px; color: #fff;
  background: linear-gradient(#2f6fc4 0%, #7fb8ec 70%, #bfe3fa 100%); }
.sky::before { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background-image: url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='900' height='450'><filter id='c' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='0.005 0.012' numOctaves='5' stitchTiles='stitch' seed='21'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  5 0 0 0 -2.4'/></filter><rect width='900' height='450' filter='url(%23c)'/></svg>");
  background-size: 900px 450px; background-repeat: repeat-x; background-position: 0 100%;
  animation: drift 120s linear infinite; }
.sky.off-screen::before { animation-play-state: paused; }
@keyframes drift { to { background-position: -900px 100%; } }
@media (prefers-reduced-motion: reduce) { .sky::before { animation: none; } }
.sky-title { display: inline-block; margin: 0; padding: 10px 14px; border-radius: 8px; background: rgb(31 82 160 / 0.85); }  /* white on this ≈ 7:1 even over clouds */
```

```js
(() => {
  const sky = document.querySelector('.sky');
  new IntersectionObserver(([entry]) => {
    sky.classList.toggle('off-screen', !entry.isIntersecting);
  }).observe(sky);
})();
```

- Numbers: `baseFrequency` 0.005 0.012 (clouds ~150-250px), 5 octaves; alpha = 5 x noise - 2.4, so clouds start where noise > 0.48; tile 900 x 450 with `stitch`, so the 900px drift is seamless; 120 s per loop (~7.5 px/s).
- Reduced motion: the drift stops (CSS rule). Off-screen: JS adds `.off-screen` and pauses it.
- Performance: the drift animates `background-position` on a static tile, which is cheap. Do not add filters to the animated element.
- Contrast: clouds can drift under any text, so white text sits on the `.sky-title` panel (rgb(31 82 160 / 0.85), ≈ 7:1); without a panel white text over a cloud fails.
- **Mistake:** using the same gradient without `stitch` shows a visible seam every 900px.

## Fluted glass

Reeded glass: a blurred, translucent panel with vertical light and dark stripes over whatever is behind it.

**Fits:** cards or sidebars over images or colour fields, privacy panels, shower-door style accents. **Not:** over plain white (nothing to blur, the effect vanishes) or as the panel behind long text.

```html
<div class="fluted-stage">
  <div class="fluted">
    <h2>Studio</h2>
    <p>Reeded glass panel over the page.</p>
  </div>
</div>
```

```css
.fluted-stage { display: grid; place-items: center; min-height: 360px; padding: 24px;
  background: radial-gradient(circle at 30% 40%, #ff8a5b 0 18%, transparent 19%),
    linear-gradient(120deg, #2b5876, #4e4376); }
.fluted { position: relative; isolation: isolate; max-width: 360px; padding: 28px; border-radius: 14px; color: #0b1620;
  background: rgb(240 248 255 / 0.28); -webkit-backdrop-filter: blur(10px) saturate(1.1); backdrop-filter: blur(10px) saturate(1.1); }
.fluted::before { content: ""; position: absolute; inset: 0; z-index: -1; border-radius: inherit; pointer-events: none;
  background: repeating-linear-gradient(90deg, rgb(255 255 255 / 0.5) 0 2px, rgb(255 255 255 / 0) 4px 6px,
    rgb(0 30 50 / 0.12) 8px 10px, rgb(255 255 255 / 0) 12px); }
@supports not (backdrop-filter: blur(1px)) {
  .fluted { background: rgb(240 248 255 / 0.92); }
}
```

- Numbers: blur 8-12px; panel alpha 0.2-0.35; stripe period 12px (8-16px range); stripe colours at 0.5 white and 0.12 navy.
- Fallback: without `backdrop-filter` the panel becomes almost solid, so text stays readable.
- Static: no motion, no reduced-motion rule needed. Performance: `backdrop-filter` is costly on large or scrolling areas; keep panels small and not stacked.
- Contrast: #0b1620 must reach 4.5:1 against the lightest and darkest backdrop under the panel; the panel alpha is what protects it.
- **Mistake:** stripes thinner than ~6px or at high contrast cause moire and make text vibrate. Use soft low-alpha stripes.
