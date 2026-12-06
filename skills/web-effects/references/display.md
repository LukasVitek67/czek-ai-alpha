# Display effects

```js
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
```

## Split-flap display

Characters flip through letters like an airport departure board until they land on the target text.

```html
<div class="flap-board" aria-label="DEPARTURES" data-text="DEPARTURES"></div>
```

```css
.flap-board { display: flex; gap: 4px; font: 700 clamp(24px, 5vw, 48px)/1 ui-monospace, monospace; }
.flap { position: relative; width: 1.1ch; height: 1.4em; display: grid; place-items: center; background: #1d1d1f; color: #f5f5f0;
  border-radius: 4px; perspective: 300px; overflow: hidden; }
.flap::after { content: ''; position: absolute; inset: 50% 0 auto 0; height: 1px; background: rgb(0 0 0 / 0.6); }
.flap.tick { animation: flap 70ms ease-in; }
@keyframes flap { from { transform: rotateX(-60deg); filter: brightness(0.7); } }
```

```js
function splitFlap(board, target, { chars = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:', step = 55 } = {}) {
  board.setAttribute('aria-label', target);
  board.innerHTML = '';
  const cells = [...target].map(() => { const c = document.createElement('span'); c.className = 'flap'; c.setAttribute('aria-hidden', 'true'); c.textContent = ' '; board.append(c); return c; });
  if (reduceMotion) { cells.forEach((c, i) => { c.textContent = target[i]; }); return; }
  cells.forEach((cell, i) => {
    const goal = Math.max(0, chars.indexOf(target[i].toUpperCase()));
    let k = Math.max(0, goal - 8);              // at most ~9 flips per cell: settles in < 1 s
    const spin = () => {
      cell.textContent = chars[k]; cell.classList.remove('tick'); void cell.offsetWidth; cell.classList.add('tick');
      if (k === goal) { cell.textContent = target[i]; return; }
      k = (k + 1) % chars.length;
      setTimeout(spin, step);
    };
    setTimeout(spin, i * 60);
  });
}
// splitFlap(document.querySelector('.flap-board'), 'DEPARTURES');
```

Each cell flips through at most ~9 letters before its target, so the board settles in under a second.
Screen readers get the final text from `aria-label` once.

## Cover Flow

A 3D carousel: the centred item faces the viewer, neighbours are rotated and stacked to the sides.

```html
<div class="coverflow" tabindex="0" aria-roledescription="carousel" aria-label="Albums">
  <figure class="cf-item"><img src="a.jpg" alt="Album A"></figure> … more figures …
</div>
```

```css
.coverflow { position: relative; height: 320px; perspective: 1200px; overflow: hidden; outline-offset: 4px; }
.cf-item { position: absolute; left: 50%; top: 20px; width: 220px; margin: 0 0 0 -110px; transform-style: preserve-3d;
  transition: transform 450ms cubic-bezier(0.22, 1, 0.36, 1), opacity 450ms; -webkit-box-reflect: below 2px linear-gradient(transparent 70%, rgb(0 0 0 / 0.25)); }
.cf-item img { width: 100%; display: block; border-radius: 4px; }
```

```js
function coverFlow(root) {
  const items = [...root.querySelectorAll('.cf-item')];
  let cur = Math.floor(items.length / 2);
  const render = () => items.forEach((it, i) => {
    const d = i - cur, a = Math.abs(d);
    it.style.transform = d === 0 ? 'translateZ(120px)' : `translateX(${Math.sign(d) * (140 + a * 50)}px) rotateY(${-Math.sign(d) * 60}deg)`;
    it.style.zIndex = String(100 - a);
    it.style.opacity = a > 4 ? '0' : '1';
    it.setAttribute('aria-current', d === 0 ? 'true' : 'false');
  });
  const go = (n) => { cur = Math.max(0, Math.min(items.length - 1, n)); render(); };
  items.forEach((it, i) => it.addEventListener('click', () => go(i)));
  root.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(cur + 1); if (e.key === 'ArrowLeft') go(cur - 1); });
  root.addEventListener('wheel', (e) => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); go(cur + Math.sign(e.deltaX)); } }, { passive: false });
  if (reduceMotion) items.forEach((it) => { it.style.transition = 'none'; });
  render();
}
```

Only horizontal wheel/trackpad gestures are captured; vertical scroll keeps scrolling the page. Arrow keys and
clicks work; touch: add the rubber-band drag from the `motion-rules` skill, or swipe = `go(cur ± 1)`.

## Liquid metal

A chrome-like, slowly flowing metallic surface on text or a shape. CSS-only version with animated gradients and an
SVG turbulence filter for the liquid wobble.

```html
<svg width="0" height="0" aria-hidden="true" style="position:absolute">
  <filter id="liquid"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.03" numOctaves="2" seed="3">
    <animate attributeName="baseFrequency" dur="14s" values="0.012 0.03;0.02 0.05;0.012 0.03" repeatCount="indefinite"/></feTurbulence>
    <feDisplacementMap in="SourceGraphic" scale="14"/></filter>
</svg>
<h1 class="liquid-metal">CHROME</h1>
```

```css
.liquid-metal { font: 900 clamp(48px, 12vw, 160px)/0.9 system-ui, sans-serif; color: transparent; filter: url(#liquid);
  background: linear-gradient(100deg, #6b6f76 0%, #f4f6f8 18%, #8a8f97 32%, #2b2e33 48%, #dfe3e8 62%, #7c8189 78%, #f9fbfc 100%);
  background-size: 300% 100%; -webkit-background-clip: text; background-clip: text; animation: metal-flow 9s ease-in-out infinite alternate; }
@keyframes metal-flow { to { background-position: 100% 0; } }
@media (prefers-reduced-motion: reduce) { .liquid-metal { animation: none; filter: none; } }
```

The SVG filter is costly on large areas: use it on a headline or logo, not full-screen backgrounds (for those, a
WebGL shader is the right tool). Keep a solid-colour fallback readable (contrast) if `background-clip: text` fails.

## CRT effect

Old monitor look: scanlines, slight RGB fringe, vignette and flicker.

```html
<div class="crt"><div class="crt-content">…</div></div>
```

```css
.crt { position: relative; background: #0b0f0a; color: #9dff9d; overflow: hidden; border-radius: 18px / 14px;
  text-shadow: 0.6px 0 rgb(255 0 80 / 0.5), -0.6px 0 rgb(0 200 255 / 0.5), 0 0 6px rgb(120 255 120 / 0.45); }
.crt::before { content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 2;
  background: repeating-linear-gradient(to bottom, rgb(0 0 0 / 0.28) 0 1px, transparent 1px 3px); }
.crt::after { content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 3;
  background: radial-gradient(ellipse at center, transparent 55%, rgb(0 0 0 / 0.55) 100%); animation: crt-flicker 4s steps(1) infinite; }
@keyframes crt-flicker { 0%, 100% { opacity: 1; } 47% { opacity: 0.92; } 48% { opacity: 1; } 83% { opacity: 0.95; } }
@media (prefers-reduced-motion: reduce) { .crt::after { animation: none; } }
```

Flicker stays subtle (opacity ≥ 0.9, a few times per cycle): strong flashing > 3×/s can trigger seizures (WCAG
2.3.1). Body text inside a CRT block must still meet contrast; keep long text out of it.
