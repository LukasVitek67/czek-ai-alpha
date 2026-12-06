# Print and pixel

Print and pixel textures: halftone, dithering, mosaics, ASCII, square dots, blueprint grids and contour lines, all in CSS or canvas.

## Halftone

Rows of dots that get bigger where the area is dark and smaller where it is light, like a newspaper photo.

**Fits:** posters, hero backgrounds, print-style illustrations. **Not:** under body text or on photos that must stay readable.

CSS only: dots fade out across the area (two layers, big dots fading into small dots).

```html
<div class="halftone">
  <h2>Printed matter</h2>
  <p>Text sits on a solid panel, not on the dots.</p>
</div>
```

```css
.halftone { position: relative; isolation: isolate; background: #f4efe6; color: #1a1a1a; }
.halftone::before,
.halftone::after { content: ''; position: absolute; inset: 0; pointer-events: none; z-index: -1; }
.halftone::before {
  background-image: radial-gradient(circle, currentColor 2.4px, transparent 2.9px);
  background-size: 14px 14px;
  -webkit-mask-image: linear-gradient(to right, #000 0%, transparent 65%);
          mask-image: linear-gradient(to right, #000 0%, transparent 65%);
}
.halftone::after {
  background-image: radial-gradient(circle, currentColor 1.1px, transparent 1.5px);
  background-size: 14px 14px;
  -webkit-mask-image: linear-gradient(to right, transparent 30%, #000 100%);
          mask-image: linear-gradient(to right, transparent 30%, #000 100%);
}
```

Image halftone: canvas. Radius = darkness x cell/2, so a black cell fills its square and a white cell is empty.

```js
async function halftone(img, canvas, { cell = 8 } = {}) {
  await img.decode();
  const cols = Math.ceil(img.naturalWidth / cell);
  const rows = Math.ceil(img.naturalHeight / cell);
  const src = document.createElement('canvas');
  src.width = cols;
  src.height = rows;
  const sctx = src.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(img, 0, 0, cols, rows);
  const px = sctx.getImageData(0, 0, cols, rows).data;

  const dpr = window.devicePixelRatio || 1;
  const W = cols * cell;
  const H = rows * cell;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#f4efe6';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1a1a1a';

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      const darkness = 1 - (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
      const r = darkness * cell * 0.5;
      if (r < 0.3) continue;
      ctx.beginPath();
      ctx.arc(x * cell + cell / 2, y * cell + cell / 2, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
```

Usage: `halftone(document.querySelector('img.photo'), document.querySelector('canvas.halftone'), { cell: 8 });`
Cross-origin images need `crossorigin="anonymous"` on the `<img>` and CORS headers on the server, or `getImageData` throws.

Numbers: CSS dot grid 14px, dot radius 1.1-2.4px, mask stop 65%. Canvas cell 6-10px (smaller = finer, slower).

Performance: canvas runs once per image; keep the result with `canvas.toDataURL('image/png')` and reuse it as a background. Do not redraw on scroll.

Contrast: ink `#1a1a1a` on `#f4efe6` is about 15:1. Text over the dot area must sit on a solid panel.

**Mistake:** the CSS mask fades dot opacity in steps; it does not shrink the dots continuously. For true shrinking use the canvas version. Also putting dense halftone behind body text.

## Dithered images

A photo reduced to a few colours by placing pixels in patterns, like 1-bit Macintosh or fax images.

**Fits:** retro illustrations, hero images with a print or lo-fi look, avatars. **Not:** product photos, anything where colour or detail must read.

```html
<img class="dither-src" src="photo.jpg" alt="Harbour at dusk with fishing boats">
<canvas class="dither" role="img" aria-label="Harbour at dusk with fishing boats, dithered"></canvas>
```

```css
.dither-src { display: none; }
.dither { display: block; width: 100%; height: auto; image-rendering: pixelated; }
```

```js
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

async function dither(img, canvas, { levels = 2, mode = 'bayer', dark = '#1a1a1a', light = '#f5f1e8', maxWidth = 480 } = {}) {
  const L = Math.max(2, levels);
  await img.decode();
  const k = Math.min(1, maxWidth / img.naturalWidth);
  const w = Math.max(1, Math.round(img.naturalWidth * k));
  const h = Math.max(1, Math.round(img.naturalHeight * k));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h);
  const d = px.data;
  const n = w * h;

  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) v[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];

  const step = 255 / (L - 1);
  const q = new Uint8Array(n);

  if (mode === 'floyd') {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const old = Math.min(255, Math.max(0, v[i]));
        const level = Math.round(old / step);
        q[i] = level;
        const err = old - level * step;
        if (x + 1 < w) v[i + 1] += err * 7 / 16;
        if (y + 1 < h) {
          if (x > 0) v[i + w - 1] += err * 3 / 16;
          v[i + w] += err * 5 / 16;
          if (x + 1 < w) v[i + w + 1] += err * 1 / 16;
        }
      }
    }
  } else {
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const t = (bayer[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
        q[i] = Math.min(L - 1, Math.floor(v[i] / step + t));
      }
    }
  }

  const [r0, g0, b0] = hexToRgb(dark);
  const [r1, g1, b1] = hexToRgb(light);
  for (let i = 0; i < n; i++) {
    const t = q[i] / (L - 1);
    d[i * 4] = r0 + (r1 - r0) * t;
    d[i * 4 + 1] = g0 + (g1 - g0) * t;
    d[i * 4 + 2] = b0 + (b1 - b0) * t;
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(px, 0, 0);
}

(async () => {
  const img = document.querySelector('.dither-src');
  await dither(img, document.querySelector('.dither'), { levels: 2, mode: 'floyd' });
})();
```

`mode: 'bayer'` = ordered 4x4 Bayer threshold (regular cross-hatch pattern). `mode: 'floyd'` = Floyd-Steinberg error diffusion (organic, more detail). `levels: 2` gives pure black/white ink; `levels: 3-4` gives more tones.

Numbers: working width 480px (upscaled by CSS with pixelated rendering). Bayer matrix 4x4. Floyd weights 7/16, 3/16, 5/16, 1/16.

Performance: Floyd is sequential, about 1-3 ms per 100k pixels. Run once on load, cache with `canvas.toDataURL()` if the image is static. Do not dither per frame.

Contrast: dark on light palette must still meet 4.5:1 for any text placed over it (`#1a1a1a` on `#f5f1e8` passes).

**Mistake:** dithering a large photo at full resolution (muddy and slow) or drawing with `levels: 2` on an image that also carries small text, which becomes unreadable.

## Pixel mosaics

Images built from large flat squares, either by pixelating a photo or by laying out a coloured tile grid in CSS.

**Fits:** game-like or retro hero images, loading placeholders, decorative mosaic panels. **Not:** faces or text that must stay recognisable, and photos the user needs to inspect.

Photo pixelation: canvas.

```html
<img class="pixel-src" src="photo.jpg" alt="Cat sitting on a windowsill">
<canvas class="pixel-out" role="img" aria-label="Cat sitting on a windowsill, pixelated"></canvas>
```

```css
.pixel-src { display: none; }
.pixel-out { display: block; width: 100%; height: auto; image-rendering: pixelated; }
```

```js
async function pixelate(img, canvas, { block = 12 } = {}) {
  await img.decode();
  const sw = Math.max(1, Math.round(img.naturalWidth / block));
  const sh = Math.max(1, Math.round(img.naturalHeight / block));
  const small = document.createElement('canvas');
  small.width = sw;
  small.height = sh;
  small.getContext('2d').drawImage(img, 0, 0, sw, sh);

  canvas.width = sw * block;
  canvas.height = sh * block;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
}

(async () => {
  await pixelate(document.querySelector('.pixel-src'), document.querySelector('.pixel-out'), { block: 12 });
})();
```

CSS-only mosaic: a grid of coloured squares cycling through a six-colour palette.

```html
<div class="mosaic" aria-hidden="true">
  <i></i><i></i><i></i><i></i><i></i><i></i>
  <i></i><i></i><i></i><i></i><i></i><i></i>
  <i></i><i></i><i></i><i></i><i></i><i></i>
  <i></i><i></i><i></i><i></i><i></i><i></i>
</div>
```

```css
.mosaic { display: grid; grid-template-columns: repeat(6, 1fr); gap: 2px; width: min(100%, 360px); }
.mosaic i { display: block; aspect-ratio: 1; background: #888; }
.mosaic i:nth-child(6n+1) { background: #e63946; }
.mosaic i:nth-child(6n+2) { background: #f1a208; }
.mosaic i:nth-child(6n+3) { background: #2a9d8f; }
.mosaic i:nth-child(6n+4) { background: #264653; }
.mosaic i:nth-child(6n+5) { background: #f4f1de; }
.mosaic i:nth-child(6n+6) { background: #457b9d; }
```

Numbers: pixel block 8-16px for photos (12 = clear mosaic, 24 = very coarse). CSS tile 1:1 with 2px gap, palette of 4-6 colours.

Performance: canvas pixelation runs once; the output canvas is at most about 1/block of the source size, so it is cheap. Do not animate the block size per frame.

Contrast: the palette is decorative; put text on a solid panel, not on the tiles.

**Mistake:** pixelating with `imageSmoothingEnabled` left on (result looks blurry, not blocky), or forgetting to set `image-rendering: pixelated` so the upscaled canvas blurs.

## ASCII and pixels

A picture drawn with characters: each cell's brightness picks a character from a ramp.

**Fits:** terminal or hacker themes, about pages, retro decoration. **Not:** content that needs the picture to be understood by screen readers, and any non-monospace font.

```html
<figure role="img" aria-label="Portrait of a man in a blue jacket, shown as ASCII art">
  <img class="ascii-src" src="portrait.jpg" alt="Portrait of a man in a blue jacket">
  <pre class="ascii" aria-hidden="true"></pre>
</figure>
```

```css
.ascii-src { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.ascii { margin: 0; font: 8px/0.9 ui-monospace, Consolas, monospace; letter-spacing: 0; white-space: pre; color: #1a1a1a; }
```

```js
async function toAscii(img, { cols = 80, ramp = ' .:-=+*#%@' } = {}) {
  await img.decode();
  const rows = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * cols * 0.5));
  const c = document.createElement('canvas');
  c.width = cols;
  c.height = rows;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, cols, rows);
  const d = ctx.getImageData(0, 0, cols, rows).data;
  const lines = [];
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      const lum = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      line += ramp[Math.min(ramp.length - 1, Math.floor((1 - lum) * ramp.length))];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

(async () => {
  const img = document.querySelector('.ascii-src');
  document.querySelector('.ascii').textContent = await toAscii(img, { cols: 80 });
})();
```

Ramp runs light to dark: space is the lightest pixel, `@` the darkest. Reverse the ramp for a negative look.

Numbers: 60-120 columns; the 0.5 row factor compensates for characters being about twice as tall as wide. Font 8-10px; line-height 0.9.

Performance: one pass over `cols x rows` samples (a few thousand), negligible. Compute once and cache the string.

Contrast: `#1a1a1a` on `#f4efe6` is fine; light ramp characters on dark backgrounds need the same check.

**Mistake:** a proportional font (text drifts out of alignment) or a `<pre>` without `aria-hidden`, which makes screen readers read the characters one by one.

## Square-dot grids

A regular grid of small square dots that reads as a paper or tech surface.

**Fits:** section backgrounds, technical or editorial pages, behind hero copy at low contrast. **Not:** behind dense text or on the same page as blueprint or halftone.

Dots are the intersection of a vertical 2px band and a horizontal 2px band, made with two mask gradients combined by `intersect`.

```html
<section class="square-dot-hero">
  <div class="square-dots" aria-hidden="true"></div>
  <h2>Grid</h2>
</section>
```

```css
.square-dot-hero { position: relative; isolation: isolate; background: #f4f4f1; padding: 64px 24px; }
.square-dots {
  position: absolute; inset: 0; z-index: -1; pointer-events: none;
  --g: 20px; --d: 2px;
  background: rgb(29 29 31 / 0.22);
  -webkit-mask-image:
    linear-gradient(to right, #000 var(--d), transparent var(--d)),
    linear-gradient(to bottom, #000 var(--d), transparent var(--d));
          mask-image:
    linear-gradient(to right, #000 var(--d), transparent var(--d)),
    linear-gradient(to bottom, #000 var(--d), transparent var(--d));
  -webkit-mask-size: var(--g) var(--g);
          mask-size: var(--g) var(--g);
  -webkit-mask-composite: source-in;
          mask-composite: intersect;
}
.square-dots.fade {
  -webkit-mask-image:
    linear-gradient(to right, #000 var(--d), transparent var(--d)),
    linear-gradient(to bottom, #000 var(--d), transparent var(--d)),
    radial-gradient(ellipse 80% 70% at 0% 0%, #000 0%, transparent 100%);
          mask-image:
    linear-gradient(to right, #000 var(--d), transparent var(--d)),
    linear-gradient(to bottom, #000 var(--d), transparent var(--d)),
    radial-gradient(ellipse 80% 70% at 0% 0%, #000 0%, transparent 100%);
  -webkit-mask-size: var(--g) var(--g), var(--g) var(--g), 100% 100%;
          mask-size: var(--g) var(--g), var(--g) var(--g), 100% 100%;
}
@media (max-width: 600px) { .square-dots { --g: 16px; } }
```

Add `class="fade"` to `.square-dots` for the variant that fades out toward the bottom right. Grid step 16-24px (20px default), dot 2px.

Numbers: grid 20px, dot 2px, dot colour alpha 0.18-0.25 on light backgrounds.

Performance: static CSS, no cost beyond mask compositing; avoid animating the mask on large areas.

Contrast: decorative, so no text contrast needed on the dots; keep the heading on the plain background or a panel.

**Mistake:** dots at full opacity or 1px dots at 12px grids (they turn into noise, not texture).

## Blueprint grids

Blue background with fine and major white grid lines and monospace annotations.

**Fits:** technical pages, dashboards for engineering or architecture, section headers. **Not:** long reading text on top of the major lines.

```html
<section class="blueprint">
  <p class="bp-note">Plan A-01 &middot; scale 1:50 &middot; rev 3</p>
  <div class="bp-dim" aria-hidden="true"></div>
</section>
```

```css
.blueprint {
  --major: rgb(255 255 255 / 0.38);
  --minor: rgb(255 255 255 / 0.12);
  position: relative; min-height: 320px; padding: 24px; color: #fff;
  background-color: #1d4b8f;
  background-image:
    linear-gradient(to bottom, var(--major) 1px, transparent 1px),
    linear-gradient(to right, var(--major) 1px, transparent 1px),
    linear-gradient(to bottom, var(--minor) 1px, transparent 1px),
    linear-gradient(to right, var(--minor) 1px, transparent 1px);
  background-size: 50px 50px, 50px 50px, 10px 10px, 10px 10px;
  background-position: 0 0;
}
.bp-note {
  display: inline-block; margin: 0; padding: 4px 8px; border: 1px solid rgb(255 255 255 / 0.6);
  font: 500 12px/1.4 ui-monospace, SFMono-Regular, Consolas, monospace; letter-spacing: 0.06em; text-transform: uppercase;
  background: #1d4b8f;
}
.bp-dim { position: absolute; left: 24px; right: 24px; bottom: 32px; height: 1px; background: #fff; }
.bp-dim::before,
.bp-dim::after { content: ''; position: absolute; top: -6px; width: 1px; height: 13px; background: #fff; }
.bp-dim::before { left: 0; }
.bp-dim::after { right: 0; }
```

Numbers: minor 10px at alpha 0.10-0.14, major 50px at alpha 0.30-0.40, base `#1d4b8f` (white on it is about 8.5:1).

Performance: pure CSS, no cost. Do not put the grid on a `position: fixed` full-screen layer that scrolls under animation.

Contrast: white text on the base is about 8.5:1, but a major line behind small text drops the local contrast. Put small text on a solid `#1d4b8f` label, as in `.bp-note`.

**Mistake:** full-opacity white major lines (they read as ruled paper, not blueprint), or body paragraphs placed directly on the grid.

## Contour lines

Thin topographic lines that follow the level sets of a smooth noise field.

**Fits:** map-like backgrounds, hero sections about nature or terrain, subtle decoration. **Not:** behind forms or dense text; not animated (regenerating on every frame is too costly).

Approach: canvas. Gradient (Perlin) noise with rotated octaves gives a smooth height field (plain value noise leaves straight grid-aligned lines); each pixel gets a band index (`floor(height / step)`). A line is drawn where a pixel's band differs from its right or lower neighbour. This is plain thresholding, not marching squares, and it renders the same in every browser. The SVG `feTurbulence` route needs filter tricks for edges and is less reliable.

```html
<div class="topo-wrap">
  <canvas class="topo" aria-hidden="true"></canvas>
  <div class="topo-copy"><h2>Terrain</h2></div>
</div>
```

```css
.topo-wrap { position: relative; isolation: isolate; height: 360px; overflow: hidden; background: #e9efe4; }
.topo { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: -1; }
.topo-copy { position: relative; padding: 24px; color: #1f2a1f; }
```

```js
function hash(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967295;
}

// Gradient (Perlin) noise, 0..1. Not value noise: value noise leaves straight lines along its grid in the contours.
function gradNoise(x, y, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const dot = (ix, iy, dx, dy) => {
    const a = hash(ix, iy, seed) * Math.PI * 2;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  const u = fade(xf);
  const v = fade(yf);
  const n00 = dot(xi, yi, xf, yf);
  const n10 = dot(xi + 1, yi, xf - 1, yf);
  const n01 = dot(xi, yi + 1, xf, yf - 1);
  const n11 = dot(xi + 1, yi + 1, xf - 1, yf - 1);
  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return 0.5 + (nx0 + (nx1 - nx0) * v) * 0.7;
}

function fbm(x, y, seed, octaves) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * gradNoise(x, y, seed + o * 17);
    norm += amp;
    const rx = 0.8 * x - 0.6 * y;           // rotate each octave so grids of octaves do not line up
    const ry = 0.6 * x + 0.8 * y;
    x = rx * 2 + 13.7;
    y = ry * 2 + 7.1;
    amp *= 0.5;
  }
  return sum / norm;
}

function contours(canvas, { scale = 0.008, step = 0.05, octaves = 3, seed = 3 } = {}) {
  const box = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(1, Math.round(box.width));
  const h = Math.max(1, Math.round(box.height));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const out = ctx.createImageData(w, h);
  const d = out.data;

  const f = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[y * w + x] = fbm(x * scale, y * scale, seed, octaves);
  }

  const band = (i) => Math.floor(f[i] / step);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const b = band(i);
      const edge = (x + 1 < w && band(i + 1) !== b) || (y + 1 < h && band(i + w) !== b);
      if (edge) {
        const k = i * 4;
        d[k] = 60;
        d[k + 1] = 90;
        d[k + 2] = 60;
        d[k + 3] = 90;
      }
    }
  }
  ctx.putImageData(out, 0, 0);
}

let topoTimer;
const topo = document.querySelector('.topo');
contours(topo);
window.addEventListener('resize', () => {
  clearTimeout(topoTimer);
  topoTimer = setTimeout(() => contours(topo), 200);
});
```

Numbers: `scale` 0.004-0.012 (lower = broader hills), `step` 0.04-0.08 (smaller = more lines), line colour `rgb(60 90 60)` at alpha 0.35 (`90/255`), 1px lines.

Performance: measured ~225 ms for a 512×360 canvas with 3 octaves (Chromium, laptop); cost grows with area × octaves. Runs on load and after resize (debounced), never per frame. Cache with `canvas.toDataURL()` if the size is fixed.

Contrast: lines are low-contrast by design; the copy must sit on the background at 4.5:1 with the lines behind it, so keep the text colour dark and the lines light.

**Mistake:** using contour lines as a full-page background behind body text, or redrawing them in an animation loop.
