# Scroll effects

Never take over the wheel (no scroll-jacking, no custom smooth-scroll speed). Effects follow native scroll.
Prefer CSS scroll-driven animations with `@supports (animation-timeline: view())`; the JS fallback uses
`IntersectionObserver` or one passive scroll listener with `requestAnimationFrame`.

```js
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
```

## Pinning

A section stays fixed while its content changes, then scrolls away. Pure CSS: `position: sticky` inside a tall wrapper.

```html
<section class="pin-wrap" style="--steps: 3">
  <div class="pin">…content that stays…</div>
</section>
```

```css
.pin-wrap { height: calc(var(--steps) * 100vh); position: relative; }
.pin { position: sticky; top: 0; height: 100vh; display: grid; place-items: center; overflow: hidden; }
```

Sticky fails if any ancestor has `overflow: hidden/auto` (use `overflow: clip` instead) or the wrapper is not taller
than the pinned box. Progress inside the pin (0–1) for JS:
`(scrollY - wrap.offsetTop) / (wrap.offsetHeight - innerHeight)`, clamped.

## Stacking cards

Cards stick on top of each other while scrolling; covered cards shrink slightly.

```html
<div class="stack"><article class="stack-card" style="--i:0">…</article><article class="stack-card" style="--i:1">…</article><article class="stack-card" style="--i:2">…</article></div>
```

```css
.stack { display: grid; gap: 40vh; padding-bottom: 20vh; }
.stack-card { position: sticky; top: calc(10vh + var(--i) * 24px); min-height: 60vh; border-radius: 16px; background: #fff;
  box-shadow: 0 -8px 24px rgb(0 0 0 / 0.08); transform-origin: top center; }
@supports (animation-timeline: view()) {
  .stack-card { animation: stack-shrink linear both; animation-timeline: view(); animation-range: exit-crossing 0% exit-crossing 60%; }
  @keyframes stack-shrink { to { transform: scale(0.92); filter: brightness(0.85); } }
}
@media (prefers-reduced-motion: reduce) { .stack-card { animation: none; } }
```

Works without the scroll-driven part (cards still stack); the shrink is the enhancement.

## Scrollytelling

A sticky graphic on one side changes as text steps scroll past on the other side.

```html
<section class="story">
  <div class="story-graphic" aria-hidden="true"><img data-step-img src="s1.jpg" alt=""></div>
  <div class="story-steps">
    <p class="step" data-img="s1.jpg">Step one text…</p>
    <p class="step" data-img="s2.jpg">Step two text…</p>
  </div>
</section>
```

```css
.story { display: grid; grid-template-columns: 1fr 1fr; gap: 4rem; }
.story-graphic { position: sticky; top: 10vh; height: 80vh; display: grid; place-items: center; }
.story-graphic img { max-width: 100%; transition: opacity 300ms; }
.step { min-height: 80vh; display: flex; align-items: center; opacity: 0.35; transition: opacity 300ms; }
.step.active { opacity: 1; }
@media (max-width: 800px) { .story { grid-template-columns: 1fr; } .story-graphic { top: 0; height: 50vh; z-index: -1; } }
```

```js
const gImg = document.querySelector('[data-step-img]');
const io = new IntersectionObserver((es) => es.forEach((e) => {
  if (!e.isIntersecting) return;
  document.querySelectorAll('.step.active').forEach((s) => s.classList.remove('active'));
  e.target.classList.add('active');
  if (gImg.getAttribute('src') !== e.target.dataset.img) gImg.src = e.target.dataset.img;
}), { rootMargin: '-45% 0px -45% 0px' });
document.querySelectorAll('.step').forEach((s) => io.observe(s));
```

The text carries the story; the graphic is supporting (hence `aria-hidden`). Every step must make sense read alone.

## Horizontal scroll

Vertical scrolling moves a row of panels sideways inside a pinned section.

```html
<section class="hs" style="--panels: 4"><div class="hs-pin"><div class="hs-track">…4 panels…</div></div></section>
```

```css
.hs { height: calc(var(--panels) * 100vh); }
.hs-pin { position: sticky; top: 0; height: 100vh; overflow: hidden; }
.hs-track { display: flex; height: 100%; width: calc(var(--panels) * 100vw); }
.hs-track > * { flex: 0 0 100vw; }
@supports (animation-timeline: view()) {
  .hs { view-timeline-name: --hs; }
  .hs-track { animation: hs-move linear both; animation-timeline: --hs; animation-range: contain 0% contain 100%; }
  @keyframes hs-move { to { transform: translateX(calc((var(--panels) - 1) * -100vw)); } }
}
@supports not (animation-timeline: view()) { .hs { height: auto; } .hs-pin { position: static; height: auto; overflow-x: auto; scroll-snap-type: x mandatory; } .hs-track > * { scroll-snap-align: start; } }
@media (prefers-reduced-motion: reduce) { .hs { height: auto; } .hs-pin { position: static; height: auto; overflow-x: auto; } .hs-track { animation: none; } }
```

Fallback = a normal swipeable row with scroll snap. Panels must be reachable by keyboard (focusable links inside
scroll them into view).

## Scroll text reveal

Words of a big paragraph go from dim to full as you scroll through it.

```html
<p class="scroll-words" data-split>Design is not just what it looks like and feels like. Design is how it works.</p>
```

```css
.scroll-words .w { opacity: 0.2; transition: opacity 200ms linear; }
.scroll-words .w.on { opacity: 1; }
@media (prefers-reduced-motion: reduce) { .scroll-words .w { opacity: 1; } }
```

```js
document.querySelectorAll('[data-split]').forEach((p) => {
  const text = p.textContent.trim();
  p.setAttribute('aria-label', text);
  p.innerHTML = text.split(/\s+/).map((w) => `<span class="w" aria-hidden="true">${w.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</span>`).join(' ');
  if (reduceMotion) return;
  const words = [...p.querySelectorAll('.w')];
  const update = () => {
    const r = p.getBoundingClientRect(), vh = innerHeight;
    const prog = Math.min(1, Math.max(0, (vh * 0.85 - r.top) / (r.height + vh * 0.35)));
    const n = Math.round(prog * words.length);
    words.forEach((w, i) => w.classList.toggle('on', i < n));
  };
  addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
  update();
});
```

Only for one or two statement paragraphs, never for body copy.

## Image sequence on scroll

Scrolling scrubs through frames (product rotating, video-like) drawn on a canvas.

```html
<section class="seq" style="height: 300vh"><canvas class="seq-canvas" width="1280" height="720" aria-label="Product rotating"></canvas></section>
```

```css
.seq-canvas { position: sticky; top: 0; width: 100%; height: 100vh; object-fit: contain; }
```

```js
function imageSequence(section, canvas, frameUrl, count) {
  const ctx = canvas.getContext('2d'), frames = [];
  let current = -1;
  const draw = (i) => { const img = frames[i]; if (img?.complete && i !== current) { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height); current = i; } };
  for (let i = 0; i < count; i++) { const img = new Image(); img.src = frameUrl(i); if (i === 0) img.onload = () => draw(0); frames.push(img); }
  if (reduceMotion) return;                                   // first frame only
  const onScroll = () => {
    const prog = Math.min(1, Math.max(0, (scrollY - section.offsetTop) / (section.offsetHeight - innerHeight)));
    requestAnimationFrame(() => draw(Math.round(prog * (count - 1))));
  };
  addEventListener('scroll', onScroll, { passive: true });
}
// imageSequence(document.querySelector('.seq'), document.querySelector('.seq-canvas'), (i) => `/frames/${String(i + 1).padStart(4, '0')}.webp`, 120);
```

Budget: ≤ 120 frames, WebP/AVIF, ≤ 30–60 kB each; load the first frame eagerly, the rest after page load. A short
muted `<video>` scrubbed via `currentTime` is lighter for long sequences, but seeks less smoothly.

## Reveal footer

The footer sits fixed underneath the page; the last section scrolls away to uncover it.

```html
<main class="above-footer">…page…</main>
<footer class="reveal-footer">…</footer>
```

```css
.above-footer { position: relative; z-index: 1; background: var(--bg, #fff); margin-bottom: var(--footer-h, 60vh); box-shadow: 0 20px 40px rgb(0 0 0 / 0.12); }
.reveal-footer { position: fixed; inset: auto 0 0 0; height: var(--footer-h, 60vh); z-index: 0; }
@media (max-height: 600px), (prefers-reduced-motion: reduce) { .above-footer { margin-bottom: 0; } .reveal-footer { position: static; height: auto; } }
```

The footer height must fit on screen (otherwise its top is unreachable): keep it ≤ ~70vh and fall back to a normal
footer on short screens. The main content needs an opaque background.
