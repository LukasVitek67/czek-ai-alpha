# Pointer effects

All of these are for fine pointers only. Wrap the JS in:

```js
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
```

## Holographic card

A card tilts toward the cursor and a rainbow/foil highlight follows it, like a trading card.
**Fits:** one hero card, membership card, product shot. Not a grid of 30 cards.

```html
<div class="holo"><img src="card.jpg" alt="Member card"><span class="holo-shine" aria-hidden="true"></span></div>
```

```css
.holo { --rx: 0deg; --ry: 0deg; --mx: 50%; --my: 50%; position: relative; border-radius: 16px; overflow: hidden;
  transform: perspective(900px) rotateX(var(--rx)) rotateY(var(--ry)); transition: transform 400ms cubic-bezier(0.22, 1, 0.36, 1); }
.holo:hover { transition-duration: 80ms; }
.holo img { display: block; width: 100%; }
.holo-shine { position: absolute; inset: 0; mix-blend-mode: color-dodge; opacity: 0; transition: opacity 300ms;
  background: radial-gradient(circle at var(--mx) var(--my), rgb(255 255 255 / 0.55), transparent 45%),
    repeating-linear-gradient(115deg, #ff6b6b33 0 6%, #ffd93d33 6% 12%, #6bcb7733 12% 18%, #4d96ff33 18% 24%); }
.holo:hover .holo-shine { opacity: 1; }
```

```js
document.querySelectorAll('.holo').forEach((el) => {
  if (!finePointer || reduceMotion) return;
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty('--ry', `${(x - 0.5) * 16}deg`);
    el.style.setProperty('--rx', `${(0.5 - y) * 16}deg`);
    el.style.setProperty('--mx', `${x * 100}%`);
    el.style.setProperty('--my', `${y * 100}%`);
  });
  el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
});
```

Tilt ≤ 8° each way; the foil is a gradient, not an image, so it costs nothing to load.

## Magnetic button

The button is pulled a few px toward the cursor when it comes near, and springs back when it leaves.
**Fits:** one primary CTA. Never on every link.

```js
document.querySelectorAll('.magnetic').forEach((el) => {
  if (!finePointer || reduceMotion) return;
  const strength = 0.3, radius = 80;           // px of extra reach around the button
  el.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)';
  window.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const dx = e.clientX - cx, dy = e.clientY - cy;
    const near = Math.abs(dx) < r.width / 2 + radius && Math.abs(dy) < r.height / 2 + radius;
    el.style.transform = near ? `translate(${dx * strength}px, ${dy * strength}px)` : '';
  }, { passive: true });
});
```

Keep the pull ≤ ~12 px so the target does not run away from the cursor (Fitts's law).

## Dock magnification

Icons in a row grow based on cursor distance, like the macOS dock.

```html
<nav class="dock" aria-label="Apps"><a href="#" class="dock-item" aria-label="Mail">…</a><a href="#" class="dock-item" aria-label="Notes">…</a></nav>
```

```css
.dock { display: flex; align-items: flex-end; gap: 8px; padding: 8px; }
.dock-item { --s: 1; width: 48px; height: 48px; transform: scale(var(--s)); transform-origin: bottom center;
  transition: transform 120ms ease-out; margin-inline: calc((var(--s) - 1) * 12px); }
```

```js
document.querySelectorAll('.dock').forEach((dock) => {
  if (!finePointer || reduceMotion) return;
  const items = [...dock.querySelectorAll('.dock-item')], max = 1.6, range = 150;
  dock.addEventListener('pointermove', (e) => {
    for (const it of items) {
      const r = it.getBoundingClientRect(), d = Math.abs(e.clientX - (r.left + r.width / 2));
      it.style.setProperty('--s', 1 + (max - 1) * Math.max(0, Math.cos(Math.min(d / range, 1) * Math.PI / 2)));
    }
  });
  dock.addEventListener('pointerleave', () => items.forEach((it) => it.style.setProperty('--s', 1)));
});
```

`margin-inline` grows with the scale so neighbours make room (this one property does trigger layout; fine for a
dock of ≤ 12 items, not for big grids); ≤ 1.6× keeps it readable.

## Text roll on hover

The label slides up and an identical copy rolls in from below.

```html
<a class="roll" href="#" aria-label="Contact"><span class="roll-in" aria-hidden="true" data-text="Contact">Contact</span></a>
```

```css
.roll { display: inline-block; overflow: hidden; line-height: 1.2; height: 1.2em; vertical-align: bottom; }
.roll-in { display: block; position: relative; transition: transform 350ms cubic-bezier(0.65, 0, 0.35, 1); }
.roll-in::after { content: attr(data-text); position: absolute; left: 0; top: 100%; }
.roll:hover .roll-in, .roll:focus-visible .roll-in { transform: translateY(-100%); }
@media (prefers-reduced-motion: reduce) { .roll-in { transition: none; } }
```

Per-letter stagger variant: split the word into `<span style="--i:n">` letters, each with
`transition-delay: calc(var(--i) * 20ms)`; keep `aria-label` on the link.

## Hover image reveal

Hovering a list item (project name) shows its image following the cursor.

```html
<ul class="reveal-list"><li><a href="/p/a" data-img="a.jpg">Project A</a></li><li><a href="/p/b" data-img="b.jpg">Project B</a></li></ul>
<img class="reveal-img" alt="" aria-hidden="true">
```

```css
.reveal-img { position: fixed; left: 0; top: 0; width: 280px; aspect-ratio: 4 / 3; object-fit: cover; pointer-events: none;
  opacity: 0; scale: 0.9; transition: opacity 200ms, scale 200ms; z-index: 10; border-radius: 8px; }
.reveal-img.on { opacity: 1; scale: 1; }   /* position comes from JS via transform; scale is a separate property */
```

```js
const img = document.querySelector('.reveal-img');
if (img && finePointer) {
  let x = 0, y = 0, tx = 0, ty = 0;
  document.querySelectorAll('.reveal-list a').forEach((a) => {
    new Image().src = a.dataset.img;                       // preload, no flash on first hover
    a.addEventListener('pointerenter', () => { img.src = a.dataset.img; img.classList.add('on'); });
    a.addEventListener('pointerleave', () => img.classList.remove('on'));
  });
  addEventListener('pointermove', (e) => { tx = e.clientX; ty = e.clientY; }, { passive: true });
  (function loop() {
    x += (tx - x) * (reduceMotion ? 1 : 0.15); y += (ty - y) * (reduceMotion ? 1 : 0.15);
    img.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    requestAnimationFrame(loop);
  })();
}
```

The image is decorative (`alt=""`): the link text carries the meaning. On touch the list is just a list.

## Image trail

Moving the cursor across a section leaves a short trail of images that fade out.

```js
function imageTrail(area, srcs, { gap = 80, life = 900, max = 8 } = {}) {
  if (!finePointer || reduceMotion) return;
  let lastX = 0, lastY = 0, i = 0;
  srcs.forEach((s) => { new Image().src = s; });
  area.style.position = 'relative'; area.style.overflow = 'hidden';
  area.addEventListener('pointermove', (e) => {
    const r = area.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (Math.hypot(x - lastX, y - lastY) < gap) return;
    lastX = x; lastY = y;
    const img = document.createElement('img');
    img.src = srcs[i++ % srcs.length]; img.alt = ''; img.setAttribute('aria-hidden', 'true');
    Object.assign(img.style, { position: 'absolute', left: x + 'px', top: y + 'px', width: '160px', pointerEvents: 'none',
      transform: 'translate(-50%, -50%) scale(0.8)', transition: `transform ${life}ms cubic-bezier(0.22,1,0.36,1), opacity ${life}ms ease-in` });
    area.append(img);
    requestAnimationFrame(() => { img.style.transform = 'translate(-50%, -50%) scale(1)'; img.style.opacity = '0'; });
    setTimeout(() => img.remove(), life);
    while (area.querySelectorAll('img').length > max) area.querySelector('img').remove();
  });
}
```

Spawn by distance (not every event) and cap the number of images; use small, compressed images.
