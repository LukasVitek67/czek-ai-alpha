---
name: motion-rules
description: Six concrete UI motion patterns with timings and working CSS/JS - pulse to confirm, expand the same element, crossfade icons with blur, rubber band past the edge, reveal masks, stage the focus. Use when adding feedback after an action, opening details from a card or list item, swapping an icon, building drag/carousel/sheet bounds, revealing content on load or scroll, or opening a dialog/spotlight, or when the user names one of these patterns.
---

# Motion rules

Six patterns. Each: when to use it, the rule with numbers, working code, the reduced-motion version, and the typical
mistake. Animate only `transform`, `opacity`, `filter` and `clip-path` (compositor-friendly); never `width`, `height`,
`top`, `left` for these effects. Every pattern must work with `prefers-reduced-motion: reduce` (the result state
appears, the movement does not). Motion explains a change; if it explains nothing, leave it out.

Shared easing tokens (use them, do not invent new curves per element):

```css
:root {
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);     /* entering, expanding */
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);  /* moving between two places */
  --ease-in: cubic-bezier(0.55, 0, 1, 0.45);      /* leaving */
}
```

## 1. Pulse to confirm

**When:** an action succeeded with no page change: copied, saved, added to cart, liked, toggled.
**Rule:** one short pulse on the element that was acted on, 250–400 ms, scale ≤ 1.06 or a ring that grows and fades.
Exactly once per action, never looping. Pair it with a state change that stays (icon becomes a check, count goes up),
because the pulse itself disappears. Errors do not pulse; they shake ≤ 2× or just show the message.

```css
@keyframes confirm-pulse { 0% { transform: scale(1); } 40% { transform: scale(1.06); } 100% { transform: scale(1); } }
@keyframes confirm-ring { from { box-shadow: 0 0 0 0 color-mix(in srgb, currentColor 45%, transparent); }
                          to   { box-shadow: 0 0 0 10px transparent; } }
.is-confirmed { animation: confirm-pulse 320ms var(--ease-out), confirm-ring 420ms var(--ease-out); }
@media (prefers-reduced-motion: reduce) { .is-confirmed { animation: none; outline: 2px solid currentColor; outline-offset: 2px; } }
```

```js
function confirmPulse(el) {
  el.classList.remove('is-confirmed');
  void el.offsetWidth;                 // restart the animation on repeated clicks
  el.classList.add('is-confirmed');
  el.addEventListener('animationend', () => el.classList.remove('is-confirmed'), { once: true });
}
```

**Mistake:** pulsing a far-away toast instead of the button the user touched; pulsing before the server confirmed
(pulse after success, show pending state before).

## 2. Expand the same element

**When:** a card, list row, thumbnail or button opens into a detail view, sheet or larger panel.
**Rule:** the thing the user clicked becomes the detail: it grows from its own position and size into the new one,
and closing shrinks it back to the same spot. No new panel appearing from nowhere. 250–400 ms, `--ease-out` opening,
slightly faster closing (≈ 0.8× the duration). Content inside fades in after ~40 % of the motion, so text is not
squashed. Keep scroll position of the list behind it.

Preferred: View Transitions API (Chrome/Edge/Safari 18+), with a fallback that just switches.

```css
::view-transition-group(*) { animation-duration: 320ms; animation-timing-function: var(--ease-out); }
@media (prefers-reduced-motion: reduce) { ::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation: none; } }
```

```js
function expand(card, detail, render) {
  const name = 'expand-' + (card.dataset.id || 'item');
  card.style.viewTransitionName = name;
  const swap = () => { render(); card.style.viewTransitionName = ''; detail.style.viewTransitionName = name; };
  if (!document.startViewTransition) return swap();
  document.startViewTransition(swap).finished.finally(() => { detail.style.viewTransitionName = ''; });
}
```

Without View Transitions use FLIP: measure `first = card.getBoundingClientRect()`, render the detail, measure
`last`, set `transform: translate(dx, dy) scale(sx, sy)` from first to last on the detail with `transform-origin:
top left`, then animate the transform to none.

**Mistake:** a modal sliding up from the bottom when the user clicked a card in the middle of the grid; the detail
closing to a different place than it came from; animating `width/height` (layout jank).

## 3. Crossfade icons with blur

**When:** one icon replaces another in the same place: copy → check, play → pause, menu → close, sun → moon, send → spinner.
**Rule:** both icons stacked in one grid cell; outgoing goes to `opacity 0`, `blur(4px)`, `scale(0.8)`, incoming comes
from the same values to normal. 150–220 ms, both at the same time. The button keeps its size (no layout shift) and
its accessible name updates with the icon.

```html
<button class="icon-swap" data-state="a" aria-label="Copy">
  <svg class="icon icon-a" aria-hidden="true"><!-- copy icon --></svg>
  <svg class="icon icon-b" aria-hidden="true"><!-- check icon --></svg>
</button>
```

```css
.icon-swap { display: inline-grid; place-items: center; }
.icon-swap .icon { grid-area: 1 / 1; transition: opacity 180ms var(--ease-out), filter 180ms var(--ease-out), transform 180ms var(--ease-out); }
.icon-swap[data-state="a"] .icon-b,
.icon-swap[data-state="b"] .icon-a { opacity: 0; filter: blur(4px); transform: scale(0.8); }
@media (prefers-reduced-motion: reduce) { .icon-swap .icon { transition: opacity 120ms linear; filter: none; transform: none; } }
```

```js
function swapIcon(btn, state, label) { btn.dataset.state = state; btn.setAttribute('aria-label', label); }
// copy button: swapIcon(btn, 'b', 'Copied'); setTimeout(() => swapIcon(btn, 'a', 'Copy'), 1500);
```

**Mistake:** hard swap of `innerHTML` (flash), rotating icons 180° for no reason, blur > 6 px (looks like a bug),
icons of different optical size so the button jumps.

## 4. Rubber band past the edge

**When:** dragging, swiping or custom scrolling hits a limit: carousel at first/last slide, bottom sheet pulled past
open, slider at min/max, pull-to-refresh, pan in a canvas.
**Rule:** past the edge the element still follows the finger, but with growing resistance; on release it springs back
to the edge in 300–450 ms. Never a hard stop and never unlimited travel. Do not add it on top of native scrolling
that already has it (iOS Safari, macOS): only for your own drag handling.

```js
// overshoot = how far past the edge the pointer went (px); dimension = element size along the axis
function rubberband(overshoot, dimension, c = 0.55) {
  const sign = Math.sign(overshoot), x = Math.abs(overshoot);
  return sign * (1 - 1 / ((x * c) / dimension + 1)) * dimension;
}

function dragAxis(el, { min, max }) {   // translateX limits in px, e.g. carousel { min: -(trackW - viewW), max: 0 }
  let startX = 0, base = 0, pos = 0;
  el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); startX = e.clientX; base = pos; el.style.transition = 'none'; });
  el.addEventListener('pointermove', (e) => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    const raw = base + (e.clientX - startX), size = el.parentElement.clientWidth;
    pos = raw > max ? max + rubberband(raw - max, size) : raw < min ? min + rubberband(raw - min, size) : raw;
    el.style.transform = `translateX(${pos}px)`;
  });
  el.addEventListener('pointerup', () => {
    const target = Math.min(max, Math.max(min, pos));
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.style.transition = reduce ? 'none' : 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)';
    pos = target; el.style.transform = `translateX(${pos}px)`;
  });
}
```

Set `touch-action: pan-y` on a horizontal drag area (vertical page scroll still works).

**Mistake:** linear resistance (feels like mud, not elastic); springing back with bounce past the edge again; rubber
band on page scroll in browsers that already do it.

## 5. Reveal masks

**When:** a hero headline, an image or a section appears for the first time (page load or scrolled into view).
**Rule:** the content is uncovered by a moving mask (`clip-path` or a line sliding up from under `overflow: hidden`),
not just faded. 400–700 ms for hero elements, 250–400 ms for smaller ones; lines staggered 40–80 ms; each element
reveals once, not every time it re-enters. Content is in the HTML and fully readable without JS and with reduced
motion; the hidden start state is set only when JS is running.

```css
.js .reveal { clip-path: inset(0 0 100% 0); transform: translateY(0.4em); }
.js .reveal.is-in { clip-path: inset(0 0 0 0); transform: none;
  transition: clip-path 600ms var(--ease-out), transform 600ms var(--ease-out); transition-delay: calc(var(--i, 0) * 60ms); }
.reveal-line { display: block; overflow: hidden; }                  /* wrapper per text line */
.js .reveal-line > span { display: block; transform: translateY(105%); }
.js .reveal-line.is-in > span { transform: none; transition: transform 550ms var(--ease-out); transition-delay: calc(var(--i, 0) * 60ms); }
@media (prefers-reduced-motion: reduce) { .js .reveal, .js .reveal-line > span { clip-path: none; transform: none; transition: none; } }
```

```js
document.documentElement.classList.add('js');
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
}, { rootMargin: '0px 0px -10% 0px' });
document.querySelectorAll('.reveal, .reveal-line').forEach((el) => io.observe(el));
```

Set `--i` per line/element (`style="--i:2"`) for the stagger.

**Mistake:** every paragraph on the page revealing (tiring, slows reading); content invisible when JS fails; reveal
on elements already in view at load waiting for a scroll; masks on body text the user wants to read now.

## 6. Stage the focus

**When:** one thing becomes the centre of attention: dialog, expanded card, image lightbox, command palette, onboarding
spotlight, editing one item in a list.
**Rule:** the rest of the page steps back first, then the focus arrives. Background: dim (overlay 40–60 % opacity of a
dark colour, or the page's own colour in light themes), optionally `scale(0.98)` and ≤ 4 px blur. Sequence: backdrop
0–150 ms, focused element 80–300 ms (starts during backdrop). Closing reverses faster. Keyboard focus moves into the
focused element and returns to the trigger on close; Esc and clicking the backdrop close it; background is `inert`.

```html
<dialog class="staged"><!-- content --></dialog>
```

```css
dialog.staged { opacity: 0; transform: translateY(8px) scale(0.98);
  transition: opacity 220ms var(--ease-out) 80ms, transform 260ms var(--ease-out) 80ms, overlay 260ms allow-discrete, display 260ms allow-discrete; }
dialog.staged[open] { opacity: 1; transform: none; }
@starting-style { dialog.staged[open] { opacity: 0; transform: translateY(8px) scale(0.98); } }
dialog.staged::backdrop { background: rgb(0 0 0 / 0); transition: background 150ms linear, overlay 260ms allow-discrete, display 260ms allow-discrete; }
dialog.staged[open]::backdrop { background: rgb(0 0 0 / 0.5); }
@starting-style { dialog.staged[open]::backdrop { background: rgb(0 0 0 / 0); } }
body.is-staged > main { transform: scale(0.98); filter: blur(2px); transition: transform 260ms var(--ease-out), filter 260ms var(--ease-out); }
@media (prefers-reduced-motion: reduce) { dialog.staged, dialog.staged::backdrop, body.is-staged > main { transition: none; transform: none; filter: none; } }
```

```js
function stage(dialog, trigger) {
  document.body.classList.add('is-staged');
  dialog.showModal();                                  // native: focus moves in, background inert, Esc closes
  dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };  // backdrop click
  dialog.addEventListener('close', () => { document.body.classList.remove('is-staged'); trigger?.focus(); }, { once: true });
}
```

**Mistake:** dialog and backdrop popping in at the same instant (no hierarchy); heavy blur (> 6 px) on a big page
(slow on weak GPUs); focus left on the page behind; several "focused" things at once.

## Combining

- Card → detail = **expand the same element** + **stage the focus** (the rest dims while the card grows).
- Copy button = **crossfade icons with blur** (copy → check) + **pulse to confirm**.
- Carousel = **rubber band** at the ends; slides that come into view may use a short **reveal**.
- Budget: at most one prominent motion at a time on screen; everything else ≤ 200 ms or none.
