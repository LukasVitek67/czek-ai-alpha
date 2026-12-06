# Painterly and lens

Two image treatments: a painted look (canvas strokes or SVG smear) and magnifying / distorting lenses. Pure browser APIs, no files.

```js
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
```

## Impressionist paintings

A photo rebuilt from thousands of short, semi-transparent dabs of colour that follow the edges of the picture.

**Fits:** hero images, portfolio pieces, art and gallery pages, decorative illustrations. Not for product photos,
maps, screenshots or anything where fine detail matters (text in the photo, faces that must be recognised).

### Canvas painter

```html
<figure class="art">
  <img class="art-src" src="photo.jpg" alt="Harbour at sunrise" width="1000" height="700" crossorigin="anonymous">
  <canvas class="art-canvas" aria-hidden="true"></canvas>
</figure>
```

```css
.art { position: relative; margin: 0; }
.art img { display: block; width: 100%; height: auto; }
.art canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
```

```js
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function impressionist(img, canvas, { strokes = 6000, size = 10 } = {}) {
  const maxW = 1000;
  const k = Math.min(1, maxW / img.naturalWidth);
  const w = Math.max(2, Math.round(img.naturalWidth * k));
  const h = Math.max(2, Math.round(img.naturalHeight * k));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // read pixels from a scaled copy; throws if the image is cross-origin without CORS
  const probe = document.createElement('canvas');
  probe.width = w;
  probe.height = h;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  pctx.drawImage(img, 0, 0, w, h);
  let px;
  try {
    px = pctx.getImageData(0, 0, w, h).data;
  } catch (err) {
    return null;
  }

  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    lum[i] = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2];
  }
  const L = (x, y) => lum[y * w + x];

  // Sobel gradient; brush follows the edge (gradient + 90 degrees)
  const strokeAngle = (x, y) => {
    const gx = -L(x - 1, y - 1) - 2 * L(x - 1, y) - L(x - 1, y + 1)
             + L(x + 1, y - 1) + 2 * L(x + 1, y) + L(x + 1, y + 1);
    const gy = -L(x - 1, y - 1) - 2 * L(x, y - 1) - L(x + 1, y - 1)
             + L(x - 1, y + 1) + 2 * L(x, y + 1) + L(x + 1, y + 1);
    return Math.atan2(gy, gx) + Math.PI / 2;
  };

  // underpainting: a blurred copy of the image, so gaps between strokes show colour, not blank canvas
  ctx.filter = `blur(${Math.max(2, size * 0.6)}px)`;
  ctx.drawImage(img, 0, 0, w, h);
  ctx.filter = 'none';

  const rnd = seeded(1866);
  const chunk = reduceMotion ? strokes : 300;
  let done = 0;
  let raf = 0;

  const paint = () => {
    const end = Math.min(strokes, done + chunk);
    for (; done < end; done++) {
      const x = 1 + Math.floor(rnd() * (w - 2));
      const y = 1 + Math.floor(rnd() * (h - 2));
      const p = (y * w + x) * 4;
      const len = size * (0.6 + rnd() * 0.8);
      const angle = rnd() < 0.2
        ? rnd() * Math.PI * 2
        : strokeAngle(x, y) + (rnd() - 0.5) * 0.4;
      ctx.save();
      ctx.globalAlpha = 0.5 + rnd() * 0.35;
      ctx.fillStyle = `rgb(${px[p]},${px[p + 1]},${px[p + 2]})`;
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.ellipse(0, 0, len, len * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (done < strokes) raf = requestAnimationFrame(paint);
  };

  paint();
  return () => cancelAnimationFrame(raf);
}

const art = document.querySelector('.art-src');
const artCanvas = document.querySelector('.art-canvas');
const startArt = () => impressionist(art, artCanvas);
if (art.complete) startArt();
else art.addEventListener('load', startArt, { once: true });
```

### SVG smear (lighter, no canvas)

```html
<svg width="0" height="0" aria-hidden="true" style="position:absolute">
  <filter id="painterly" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="7" result="noise"/>
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="6" xChannelSelector="R" yChannelSelector="G" result="smear"/>
    <feMorphology in="smear" operator="dilate" radius="1" result="thick"/>
    <feGaussianBlur in="thick" stdDeviation="0.6"/>
  </filter>
</svg>
<img class="painterly" src="photo.jpg" alt="Harbour at sunrise">
```

```css
.painterly { filter: url(#painterly); }
```

Turbulence makes the edges wobble (the brush smear), dilate thickens the bright strokes, blur softens the result.

**Numbers:**
- canvas max 1000 px wide; the photo is downscaled before sampling
- default 6000 strokes, 300 per frame (~20 frames, est. 0.3–0.5 s; not measured)
- `size` 8–14 px (half-length of a stroke at 1000 px width)
- alpha 0.5–0.85; 20 % random angles; ±0.2 rad jitter around the edge direction
- SVG: `baseFrequency` 0.03–0.06, `scale` 4–8, blur 0.4–0.8

**Performance:** paint once, keep the canvas, call the returned cancel function on unmount. Never paint from a
4000 px original: downscale first. The SVG filter is applied once to a static image; do not animate it or put it on
full-screen elements.

**Accessibility:** the `<img>` keeps its `alt`; the canvas is `aria-hidden="true"`. The original image is the one
read by assistive tech, the painting is decoration.

**Mistake:** drawing a cross-origin photo without `crossorigin="anonymous"` (the canvas is tainted and `getImageData`
throws; the function returns `null`), or running 50 000 strokes on a full-size photo in one frame, which freezes the page.

## Lens distortion

A bulge or magnifier that bends the image under a cursor or around a centre.

**Fits:** a single hero photo, a product or artwork detail view, a "zoom to inspect" tool, a fun micro-interaction.
Not for body text, long article images or many images on one page (each lens is a full-image filter or layer).

### Bulge via SVG displacement map

The trick: `feDisplacementMap` moves each output pixel by an amount read from a second image (`in2`). Its red channel
gives the horizontal shift, green the vertical one. Mid grey (128) means no shift. So the displacement map is a
picture of "how far each pixel should move". A `radialGradient` alone can only change brightness with the radius,
not the direction, so this code generates the map on a canvas (direction and falloff per pixel) and feeds it to the
filter as a data URI through `feImage`.

Inside the circle the sample point is pulled toward the centre, so the centre looks magnified (about 1.5× at
`strength` 0.35). At the circle edge the shift is zero, so there is no seam.

```html
<img class="bulge" src="photo.jpg" alt="Harbour at sunrise">
```

```css
.bulge { display: block; aspect-ratio: 1; width: min(90vw, 420px); object-fit: cover; }
```

```js
function bulgeMapURL(size = 256, strength = 0.35) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const cx = c.getContext('2d');
  const img = cx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      const r2 = u * u + v * v;
      const f = r2 < 1 ? strength * (1 - r2) : 0;
      const p = (y * size + x) * 4;
      d[p] = Math.round(127.5 - 127.5 * f * u);     // R: horizontal shift
      d[p + 1] = Math.round(127.5 - 127.5 * f * v); // G: vertical shift
      d[p + 2] = 128;
      d[p + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

function bulgeLens(el, { strength = 0.35 } = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  const id = 'bulge-' + Math.random().toString(36).slice(2, 8);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';

  const filter = document.createElementNS(NS, 'filter');
  filter.setAttribute('id', id);
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  filter.setAttribute('x', '0');
  filter.setAttribute('y', '0');
  filter.setAttribute('width', '100%');
  filter.setAttribute('height', '100%');

  const map = document.createElementNS(NS, 'feImage');
  map.setAttribute('href', bulgeMapURL(256, strength));
  map.setAttribute('preserveAspectRatio', 'none');
  map.setAttribute('result', 'map');

  const disp = document.createElementNS(NS, 'feDisplacementMap');
  disp.setAttribute('in', 'SourceGraphic');
  disp.setAttribute('in2', 'map');
  disp.setAttribute('xChannelSelector', 'R');
  disp.setAttribute('yChannelSelector', 'G');

  filter.append(map, disp);
  svg.append(filter);
  document.body.append(svg);

  // displacement = scale * (channel - 0.5), so scale = element width maps the map's full range to the element
  const sync = () => disp.setAttribute('scale', String(el.getBoundingClientRect().width));
  sync();
  new ResizeObserver(sync).observe(el);
  el.style.filter = `url(#${id})`;
  return svg;
}

// bulgeLens(document.querySelector('.bulge'));
```

The element must be square (`aspect-ratio: 1`), because the circle in the map is stretched over the element box.
The neutral value 128 is 0.502, not 0.5, so the image drifts by about 1 px at 420 px. Invisible in practice.

### Cursor magnifier with chromatic aberration

A circular lens shows the same image at 1.8–2× under the pointer. With `aberration` > 0 it is built from three
channel layers (red, green, blue) shifted by a few pixels and recombined with `mix-blend-mode: screen`, so the edges
get the colour fringe of a cheap lens.

```html
<div class="lens-frame">
  <img src="photo.jpg" alt="Harbour at sunrise" width="1000" height="700">
</div>
```

```css
.lens-frame { position: relative; display: inline-block; cursor: crosshair; }
.lens-frame img { display: block; max-width: 100%; height: auto; }
.lens { position: absolute; left: 0; top: 0; display: none; border-radius: 50%; pointer-events: none;
  border: 2px solid rgb(255 255 255 / 0.85); box-shadow: 0 8px 24px rgb(0 0 0 / 0.35); isolation: isolate; overflow: hidden; }
.lens i { position: absolute; inset: 0; border-radius: 50%; background-repeat: no-repeat; background-blend-mode: multiply; }
```

```js
function magnifier(frame, { zoom = 1.8, size = 160, aberration = 3 } = {}) {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const img = frame.querySelector('img');
  const src = img.currentSrc || img.src;
  const lens = document.createElement('div');
  lens.className = 'lens';
  lens.setAttribute('aria-hidden', 'true');
  lens.style.width = `${size}px`;
  lens.style.height = `${size}px`;

  const channels = aberration
    ? [['#ff0000', -aberration], ['#00ff00', 0], ['#0000ff', aberration]]
    : [['#ffffff', 0]];
  const layers = channels.map(([colour, dx]) => {
    const i = document.createElement('i');
    i.style.backgroundColor = colour;
    i.style.backgroundImage = `url("${src}")`;
    i.style.mixBlendMode = aberration ? 'screen' : 'normal';
    lens.append(i);
    return { el: i, dx };
  });
  frame.append(lens);

  frame.addEventListener('pointermove', (e) => {
    const box = img.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const inside = x >= 0 && y >= 0 && x <= box.width && y <= box.height;
    lens.style.display = inside ? 'block' : 'none';
    if (!inside) return;
    lens.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px)`;
    layers.forEach(({ el, dx }) => {
      el.style.backgroundSize = `${box.width * zoom}px ${box.height * zoom}px`;
      el.style.backgroundPosition = `${size / 2 - x * zoom + dx}px ${size / 2 - y * zoom}px`;
    });
  });
  frame.addEventListener('pointerleave', () => { lens.style.display = 'none'; });
}

// magnifier(document.querySelector('.lens-frame'));
```

Reduced motion: the CSS has no transitions or animations. The lens follows the pointer directly (that is input
feedback, not motion), so it stays on under `prefers-reduced-motion`.

**Text variant (chromatic aberration without a lens):** for headings, use text-shadow offsets instead of layers.

```css
.ca-text { text-shadow: -2px 0 0 rgb(255 0 0 / 0.55), 2px 0 0 rgb(0 80 255 / 0.55); }
```

**Numbers:**
- bulge: map 256 px, `strength` 0.3–0.4 (1.4–1.6× centre magnification), element 320–480 px square
- magnifier: lens 140–180 px, `zoom` 1.8–2.2, `aberration` 2–4 px
- source image must be at least displayed size × zoom (1000 px photo shown at 400 px with zoom 2 needs ~800 px), else the lens is blurry

**Performance:** the SVG bulge repaints the whole element on every change: keep it small and static. The magnifier does
one `getBoundingClientRect` per pointer move; fine for one lens, cache the rect on `scroll`/`resize` if you have many.
Do not put a filter on a full-screen image.

**Accessibility:** the original `<img>` keeps its `alt`. The lens is `aria-hidden="true"` (it repeats the image). The
magnifier only starts on fine pointers, so touch users get the plain image.

**Mistake:** using the bulge filter on a non-square or responsive-width element (the circle becomes an ellipse and
the scale is wrong), or enabling the magnifier without the `(hover: hover) and (pointer: fine)` check, so on a phone the
lens sticks on every tap.
