---
name: ui-animation-principles
description: The 12 classic animation principles translated to UI code with numbers - squash and stretch, anticipation, staging, pose to pose, follow through, slow in/out, arcs, secondary action, snappy timing, exaggerated feedback, solid drawing in 3D, appeal. Use when designing or reviewing any UI animation, micro-interaction or transition, or when the user names one of these principles.
---

# UI animation principles

The 12 principles from character animation, rewritten for interfaces. In UI they serve clarity and feel, never
spectacle: a product screen is not a cartoon, so every principle is used at a **small dose**. Each section: what it
means in UI, the numbers, a short code example, and when not to use it.

Hard rules for all of them:
- Animate `transform`, `opacity`, `filter`, `clip-path`. Not `width`, `height`, `top`, `left`, `margin`.
- Every animation has a `prefers-reduced-motion: reduce` version: end state without the movement.
- UI state changes 150–300 ms; big spatial moves 300–500 ms; nothing the user waits for over 500 ms.
- Frequent actions (typing, hovering list rows, keyboard navigation) get little or no motion.

## 1. Squash and stretch

**In UI:** an element deforms slightly under force to feel physical: a button squashes on press, a dragged item
stretches along its velocity, a ball-like indicator squashes on landing. Keep volume roughly constant (scaleX up →
scaleY down).
**Numbers:** press `scale(0.97)` or `scale(1.02, 0.96)`; never beyond 0.9–1.1. 80–150 ms in, spring back 200–300 ms.

```css
.btn { transition: transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1); }
.btn:active { transform: scale(0.97); transition-duration: 90ms; }
@media (prefers-reduced-motion: reduce) { .btn, .btn:active { transition: none; transform: none; } }
```

**Not for:** text blocks, dense data, anything the user reads while it moves.

## 2. Anticipation (wind-up)

**In UI:** a tiny opposite move before the main one tells the user something is about to happen: a card dips 2 px
before lifting, a drawer handle nudges before opening, a "send" icon pulls back before flying off.
**Numbers:** wind-up 60–120 ms, 2–4 px or `scale(0.98)`, then the main move. Total stays within the normal budget.

```css
@keyframes send { 0% { transform: translateX(0); } 20% { transform: translateX(-3px); } 100% { transform: translate(24px, -24px); opacity: 0; } }
.send-icon.go { animation: send 380ms cubic-bezier(0.55, 0, 0.1, 1) forwards; }
```

**Not for:** actions the user triggers dozens of times per minute (it reads as lag); keyboard-driven UI.

## 3. Staging (the focus)

**In UI:** one thing at a time gets attention; everything else steps back. Dim or blur the background behind
a dialog, keep only one prominent motion on screen, sequence entrances instead of animating everything at once.
**Numbers:** backdrop first (0–150 ms), focus element from ~80 ms; background `scale(0.98)`, blur ≤ 4 px, dim 40–60 %.
If the `motion-rules` skill is available, its "Stage the focus" section has the full dialog code.
**Not for:** decorating static pages; there is nothing to stage if nothing changes.

## 4. Pose to pose (keyframes) vs straight ahead

**In UI:** define clear key states (closed, open, loading, done) and let the browser interpolate between them; do
not script frame-by-frame motion. Each key pose must look right on its own (no broken intermediate layouts). Use
straight-ahead (physics, springs, JS per frame) only for direct manipulation: drag, swipe, scroll-linked.
**Code:** states as data attributes, transitions between them.

```css
.panel { transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out; }
.panel[data-state="closed"] { transform: translateY(8px); opacity: 0; pointer-events: none; }
.panel[data-state="open"] { transform: none; opacity: 1; }
```

**Check:** screenshot each state alone. If one looks broken, the animation will too.

## 5. Follow through and overlapping action

**In UI:** parts of a moving thing do not all stop at the same instant. A sheet stops, its handle settles 50 ms
later; a list's items arrive with a small stagger; a toast's icon finishes after the box. A slight overshoot that
settles (spring) is follow through.
**Numbers:** stagger 20–50 ms per item, max ~6 staggered items (then all at once); overshoot ≤ 3–5 %.

```css
.item { animation: in 260ms cubic-bezier(0.22, 1, 0.36, 1) both; animation-delay: calc(min(var(--i), 6) * 35ms); }
@keyframes in { from { opacity: 0; transform: translateY(6px); } }
```

**Not for:** long lists (a 40-item stagger is a 1.4 s wait), anything on a critical path.

## 6. Slow in and slow out (easing)

**In UI:** nothing in the real world starts or stops instantly. Entering elements decelerate (ease-out), leaving
elements accelerate (ease-in), moves between two places use ease-in-out. `linear` only for continuous things
(spinners, progress, marquee) and opacity crossfades.
**Tokens:**

```css
:root {
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-in: cubic-bezier(0.55, 0, 1, 0.45);
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
  --spring: cubic-bezier(0.34, 1.56, 0.64, 1);   /* small overshoot, for press/release and pops */
}
```

**Mistake:** default `ease` everywhere; ease-in on entering elements (feels sluggish at the start).

## 7. Moving in arcs

**In UI:** natural motion follows curves, not straight diagonals: an item flying to the cart, a FAB morphing into
a sheet, a card thrown away. Split X and Y into separate animations with different easings, or use `offset-path`.

```css
.fly { animation: fly-x 600ms cubic-bezier(0.4, 0, 1, 1) forwards, fly-y 600ms cubic-bezier(0, 0, 0.2, 1) forwards; }
@keyframes fly-x { to { translate: var(--dx) 0; } }
@keyframes fly-y { to { transform: translateY(var(--dy)) scale(0.3); } }
```

(`translate` and `transform` are separate properties, so the two animations combine into a curve.)
**Not for:** short UI moves under ~100 px; there the arc is invisible and costs complexity.

## 8. Secondary action

**In UI:** a smaller motion supports the main one without competing: the checkbox tick draws while the box fills,
the cart count bumps when the item lands, a chevron rotates while the accordion opens.
**Numbers:** secondary is smaller, shorter, and starts with or slightly after the primary. Never two primaries.

```css
.acc[open] .chev { transform: rotate(180deg); }
.chev { transition: transform 200ms var(--ease-out, ease-out); }
```

**Mistake:** secondary motion bigger or longer than the main one; decorative wiggles with no relation to the action.

## 9. Timing (snappy)

**In UI:** speed communicates weight and responsiveness. UI should feel snappy: fast to respond, short to finish.
**Numbers:**
- feedback on press/hover: < 100 ms to start, 100–150 ms total
- small state changes (toggle, checkbox, tooltip): 120–200 ms
- medium (dropdown, popover, toast): 180–250 ms
- large (modal, sheet, page/route change): 250–400 ms
- exit = ~70–80 % of enter duration
- bigger distance or bigger element → slightly longer, not proportionally longer
**Mistake:** one global 500 ms; slow hovers; making the user wait for an animation before they can act again
(keep elements interactive during transitions).

## 10. Exaggeration (exaggerated feedback)

**In UI:** push the important moments a bit beyond realistic so they read clearly: a wrong password field shakes,
a successful payment check pops with overshoot, the "like" heart bursts. Exaggerate **rare, meaningful** events
only; routine ones stay subtle.
**Numbers:** shake 2–3 cycles, ±4–6 px, 300–400 ms; success pop scale 0 → 1.1 → 1 in 350–450 ms.

```css
@keyframes shake { 20%, 60% { transform: translateX(-5px); } 40%, 80% { transform: translateX(5px); } }
.field.invalid { animation: shake 360ms cubic-bezier(0.36, 0.07, 0.19, 0.97); }
@keyframes pop { 0% { transform: scale(0); } 60% { transform: scale(1.1); } 100% { transform: scale(1); } }
.success-check { animation: pop 420ms var(--spring, ease-out) both; }
@media (prefers-reduced-motion: reduce) { .field.invalid, .success-check { animation: none; } }
```

Feedback must never rely on motion alone: the error also has a text message and colour/icon, announced via
`aria-live` or `aria-describedby`.

## 11. Solid drawing (in 3D)

**In UI:** elements that move in depth must keep believable volume, perspective and light: consistent
`perspective` per scene, a single light direction for shadows, shadows that grow and soften as an element lifts,
no flat elements rotating to paper-thin edges.
**Numbers:** `perspective: 800px–1500px` on the parent; tilt ≤ 10–15°; lifted shadow larger, blurrier, lighter.

```css
.scene { perspective: 1000px; }
.card3d { transform-style: preserve-3d; transition: transform 300ms var(--ease-out, ease-out), box-shadow 300ms var(--ease-out, ease-out);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.12); }
.card3d:hover { transform: rotateX(4deg) rotateY(-6deg) translateZ(12px); box-shadow: 0 18px 30px -12px rgb(0 0 0 / 0.25); }
```

**Mistake:** different perspective per element (scene looks broken); shadows that do not change with height;
`backface-visibility` forgotten on flipping cards.

## 12. Appeal

**In UI:** the sum of the above: motion that has personality consistent with the brand, is predictable, and makes
the product feel cared for. Pick a motion personality once (calm / crisp / playful) and apply the same easing tokens,
durations and overshoot amount everywhere.
**Check:** record the screen and watch at 0.25× speed: no jumps, no two things fighting for attention, no element
moving without a reason, every exit as polished as the entrance.

## Review mode

When asked to review animations: go principle by principle, one line per finding:
`principle → element/file:line → problem → fix (with numbers)`. Skip principles that do not apply. End with the
3 changes that would improve the feel most.
