# Transitions

```js
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
```

## FLIP animation

First, Last, Invert, Play: animate any layout change (reorder, filter, grid ↔ list, item moved to another container)
with transforms only. Measure positions before and after the DOM change, apply the inverse transform, then remove it.

```js
function flip(elements, mutate, { duration = 350, easing = 'cubic-bezier(0.22, 1, 0.36, 1)' } = {}) {
  const els = [...elements];
  const first = new Map(els.map((el) => [el, el.getBoundingClientRect()]));   // First
  mutate();                                                                   // change the DOM / classes
  if (reduceMotion) return;
  for (const el of els) {
    if (!el.isConnected) continue;
    const a = first.get(el), b = el.getBoundingClientRect();                  // Last
    const dx = a.left - b.left, dy = a.top - b.top, sx = a.width / (b.width || 1), sy = a.height / (b.height || 1);
    if (!dx && !dy && sx === 1 && sy === 1) continue;
    el.animate([                                                              // Invert → Play
      { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
      { transformOrigin: 'top left', transform: 'none' },
    ], { duration, easing });
  }
}
// flip(list.children, () => list.append(...[...list.children].reverse()));
```

Scaling distorts text inside; for size changes on text-heavy elements animate only translate, or counter-scale the
children. For changes between pages or big views the View Transitions API (`document.startViewTransition`) does FLIP
for you; see the `motion-rules` skill "Expand the same element".

## Curved wipe transition

Between pages or views, a shape with a curved edge sweeps across the screen, covers it, and uncovers the new content.

```html
<div class="wipe" aria-hidden="true">
  <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path class="wipe-path" d="M 0 100 V 100 Q 50 100 100 100 V 100 z"/></svg>
</div>
```

```css
.wipe { position: fixed; inset: 0; pointer-events: none; z-index: 1000; }
.wipe svg { width: 100%; height: 100%; display: block; }
.wipe-path { fill: var(--wipe, #111); }
```

```js
// Covers the screen bottom → top with a curved leading edge, runs `swap` while covered, then uncovers to the top.
async function curvedWipe(swap, { duration = 900 } = {}) {
  if (reduceMotion) { swap(); return; }
  const path = document.querySelector('.wipe-path');
  const q = duration / 4;                                    // 4 phases: curve in, fill, empty, curve out
  const frames = (from, to) => path.animate([{ d: `path("${from}")` }, { d: `path("${to}")` }], { duration: q, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' }).finished;
  const flat0 = 'M 0 100 V 100 Q 50 100 100 100 V 100 z', curved = 'M 0 100 V 50 Q 50 0 100 50 V 100 z', full = 'M 0 100 V 0 Q 50 0 100 0 V 100 z';
  const top0 = 'M 0 0 V 0 Q 50 0 100 0 V 0 z', topCurved = 'M 0 0 V 50 Q 50 100 100 50 V 0 z';
  await frames(flat0, curved); await frames(curved, full);   // cover
  await swap();                                               // change the content while covered
  await frames('M 0 0 V 100 Q 50 100 100 100 V 0 z', topCurved); await frames(topCurved, top0); // uncover
}
// link.onclick = (e) => { e.preventDefault(); curvedWipe(() => loadView(link.href)); };
```

Animating `d` with `path()` works in Chromium and Firefox; in Safari the fallback is a clip-path ellipse wipe:
`clip-path: ellipse(150% 100% at 50% 200%)` → `ellipse(150% 100% at 50% 50%)`. Keep the whole transition ≤ 1 s;
move focus to the new view's heading after the swap and announce the page change (update `document.title`).
