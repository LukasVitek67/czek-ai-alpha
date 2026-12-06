---
name: web-effects
description: Working recipes for 19 signature web effects - holographic card, image trail, text roll on hover, stacking cards, liquid metal, scrollytelling, magnetic button, image sequence on scroll, split-flap display, scroll text reveal, Cover Flow, dock magnification, pinning, hover image reveal, FLIP animation, reveal footer, CRT effect, horizontal scroll, curved wipe transition. Use when the user asks for one of these effects or for a "wow" interaction on a landing page or portfolio.
---

# Web effects

Each effect lives in a reference file with: when it fits, working HTML/CSS/JS without libraries, performance notes,
the reduced-motion and touch fallback. **Read only the file of the effect you need.**

| Effect | File |
|---|---|
| Holographic card, magnetic button, dock magnification, text roll on hover, hover image reveal, image trail | [references/pointer.md](references/pointer.md) |
| Stacking cards, pinning, scrollytelling, horizontal scroll, scroll text reveal, image sequence on scroll, reveal footer | [references/scroll.md](references/scroll.md) |
| Split-flap display, Cover Flow, liquid metal, CRT effect | [references/display.md](references/display.md) |
| FLIP animation, curved wipe transition | [references/transitions.md](references/transitions.md) |

## Rules for every effect

- **One signature effect per page section, two or three per page at most.** Effects are seasoning; a page made only
  of effects is tiring and slow.
- **Content first:** text and images are in the HTML and readable with JS off, with reduced motion and on a phone.
  The effect is added on top (progressive enhancement), never the only way to reach content.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` and `matchMedia('(prefers-reduced-motion: reduce)')`
  switch every effect to its static end state.
- **Touch:** hover and cursor effects only under `@media (hover: hover) and (pointer: fine)`; on touch the content
  is simply shown.
- **Performance:** animate `transform`, `opacity`, `filter`, `clip-path`; read layout once, write in
  `requestAnimationFrame`; passive scroll listeners or, better, CSS scroll-driven animations
  (`animation-timeline: view()/scroll()`, Chrome/Edge 115+, Safari 26+) with a JS or static fallback;
  stop work off-screen (`IntersectionObserver`). Test on a slow phone, not only a fast laptop.
- **Accessibility:** decorative layers get `aria-hidden="true"`; split text keeps the original string for screen
  readers (`aria-label` on the parent, split letters `aria-hidden`); scroll-jacking (taking over wheel speed or
  direction) is not allowed: effects follow the native scroll.

## Picking

- Portfolio / product hero: holographic card, magnetic button, text roll, hover image reveal, image trail.
- Storytelling page: scrollytelling, pinning, scroll text reveal, image sequence, horizontal scroll.
- Retro / playful brand: split-flap, CRT, liquid metal, Cover Flow, dock magnification.
- App-like transitions: FLIP, curved wipe.
