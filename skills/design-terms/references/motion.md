# Motion terms

Four motion design terms, each explained in plain words and turned into working HTML, CSS and plain JavaScript.

## Origin-aware animation
**What:** A menu or popover grows out of the button that opened it, like it came from that button. The animation starts from the side closest to the trigger.
**Why it matters:** The eye can see where the new thing came from, so the interface feels connected and less jumpy.
**Do it:**
- Scale from `0.96` to `1` and fade opacity from `0` to `1`. Never start from `scale(0)`.
- Duration `180ms`, `ease-out`. Keep it under `200ms`.
- Set `transform-origin` to the trigger side. Menu below a left-aligned button: `top left`. Menu above: `bottom left`. Menu that aligns to the right edge: `... right`.
- Compute the side in JS from `getBoundingClientRect()` each time the menu opens, because the menu can flip above or below when space runs out.
- Keep the menu in the layout while hidden (opacity `0`, `pointer-events: none`), not `display: none`, so `offsetHeight` works when you measure it.
- Reduced motion: drop the scale, keep a short fade.

```html
<div class="dt-wrap">
  <button class="dt-trigger" id="dtBtn" type="button" aria-expanded="false" aria-controls="dtMenu">Options</button>
  <ul class="dt-menu" id="dtMenu" role="menu">
    <li role="menuitem">Profile</li>
    <li role="menuitem">Settings</li>
    <li role="menuitem">Log out</li>
  </ul>
</div>
```

```css
.dt-wrap {
  position: relative;
  display: inline-block;
}

.dt-trigger {
  padding: 8px 14px;
  font: inherit;
  cursor: pointer;
}

.dt-menu {
  position: absolute;
  left: 0;
  top: calc(100% + 6px);
  min-width: 180px;
  margin: 0;
  padding: 6px;
  list-style: none;
  background: #fff;
  border: 1px solid #ddd;
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
  transform-origin: top left;
  opacity: 0;
  transform: scale(0.96);
  pointer-events: none;
  transition: opacity 180ms ease-out, transform 180ms ease-out;
}

.dt-menu.dt-open {
  opacity: 1;
  transform: scale(1);
  pointer-events: auto;
}

/* opens above the trigger */
.dt-menu.dt-above {
  top: auto;
  bottom: calc(100% + 6px);
}

/* aligns to the trigger's right edge */
.dt-menu.dt-align-end {
  left: auto;
  right: 0;
}

.dt-menu li {
  padding: 8px 10px;
  border-radius: 6px;
  cursor: pointer;
}

.dt-menu li:hover {
  background: #f2f2f2;
}

@media (prefers-reduced-motion: reduce) {
  .dt-menu,
  .dt-menu.dt-open {
    transform: none;
    transition: opacity 120ms linear;
  }
}
```

```js
const btn = document.getElementById('dtBtn');
const menu = document.getElementById('dtMenu');
const GAP = 6;

// Decide which side the menu grows from, then set transform-origin to match.
function placeMenu() {
  const r = btn.getBoundingClientRect();
  const h = menu.offsetHeight;
  const w = menu.offsetWidth;
  const spaceBelow = window.innerHeight - r.bottom;
  const above = spaceBelow < h + GAP && r.top > spaceBelow;
  const alignEnd = r.left + w > window.innerWidth - 8;

  menu.classList.toggle('dt-above', above);
  menu.classList.toggle('dt-align-end', alignEnd);
  menu.style.transformOrigin = (above ? 'bottom' : 'top') + ' ' + (alignEnd ? 'right' : 'left');
}

function setOpen(open) {
  if (open) placeMenu();
  menu.classList.toggle('dt-open', open);
  btn.setAttribute('aria-expanded', String(open));
}

btn.addEventListener('click', (e) => {
  e.stopPropagation();
  setOpen(!menu.classList.contains('dt-open'));
});

document.addEventListener('click', (e) => {
  if (!menu.contains(e.target) && e.target !== btn) setOpen(false);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') setOpen(false);
});

window.addEventListener('resize', () => {
  if (menu.classList.contains('dt-open')) placeMenu();
});
```

**Check:** Scroll so the button sits near the bottom of the window. Open the menu: it should open above and DevTools should show computed `transform-origin: bottom left`. Click the button near the top: origin `top left`. Enable a slow animation (DevTools > Animations, 10%) and confirm the menu grows from the button side, never from the centre. In DevTools > Rendering, set "Emulate CSS media feature prefers-reduced-motion" to `reduce` and confirm there is no scale.

## Stagger
**What:** Items appear one after another instead of all at once, like dominoes falling in a row. Each item starts a little later than the one before it.
**Why it matters:** A short delay between items guides the eye down the list and makes the content feel like it is arriving rather than popping in.
**Do it:**
- Delay per item `20-50ms`. Use `30ms`.
- Cap the total delay at `300ms`, so item 40 is not waiting 1.2 seconds. JS equivalent: `delay = Math.min(i * 30, 300)`. The CSS below does the same with `min()`.
- Pass the index through the custom property `--i` and use `transition-delay: min(calc(var(--i) * 30ms), 300ms)`.
- Per item: fade `0` to `1` and move `8px` up to `0`. Duration `240ms`, `ease-out`.
- Only stagger on first appearance. Store a `data-played` flag on the list. On later re-renders set `--i` to `0`, so new items show at once.
- If the list is below the fold, call `renderItems` from an `IntersectionObserver` callback the first time it becomes visible.
- Reduced motion: items are visible immediately, no transition.

```html
<ul class="dt-stagger" id="dtList"></ul>
<button class="dt-btn" id="dtReload" type="button">Re-render list</button>
```

```css
.dt-stagger {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
  max-width: 320px;
}

.dt-item {
  padding: 12px 14px;
  background: #fff;
  border: 1px solid #e5e5e5;
  border-radius: 8px;
  opacity: 0;
  transform: translateY(8px);
  transition: opacity 240ms ease-out, transform 240ms ease-out;
  transition-delay: min(calc(var(--i, 0) * 30ms), 300ms);
}

.dt-item.dt-in {
  opacity: 1;
  transform: none;
}

.dt-btn {
  margin-top: 12px;
  padding: 8px 14px;
  font: inherit;
  cursor: pointer;
}

@media (prefers-reduced-motion: reduce) {
  .dt-item {
    opacity: 1;
    transform: none;
    transition: none;
  }
}
```

```js
const list = document.getElementById('dtList');
const reloadBtn = document.getElementById('dtReload');
const ITEMS = ['Design', 'Build', 'Test', 'Ship', 'Measure', 'Repeat'];

function renderItems(labels) {
  const firstTime = !list.dataset.played;
  list.textContent = '';

  labels.forEach((label, i) => {
    const li = document.createElement('li');
    li.className = 'dt-item';
    li.textContent = label;
    // Stagger only the first time; later renders appear at once.
    li.style.setProperty('--i', firstTime ? i : 0);
    list.appendChild(li);
  });

  void list.offsetWidth; // force reflow so the hidden state is painted before the class is added
  list.querySelectorAll('.dt-item').forEach((li) => li.classList.add('dt-in'));
  list.dataset.played = '1';
}

reloadBtn.addEventListener('click', () => renderItems(ITEMS));

renderItems(ITEMS);
```

**Check:** Reload the page: six items should appear one by one, about 30ms apart. Click "Re-render list": all items should appear together with no delay. In DevTools, select an item and confirm computed `transition-delay` is `0s` (or `--i` is `0`) after a re-render, and `150ms` for the 6th item on first load. Test with 30 items: the 11th and later should share the `300ms` delay. Reduced motion: no fade, items visible at once.

## Interruptible animation
**What:** The user can change their mind in the middle of an animation, and it turns around from where it is instead of making them wait until it ends.
**Why it matters:** Fast clicks and quick back-and-forth feel responsive. If the interface blocks input until an animation finishes, it feels slow and broken.
**Do it:**
- CSS `transition` is interruptible. When the target changes mid-flight, it reverses from the current value. Use it for toggles (drawers, panels, menus).
- CSS `@keyframes` animations are not interruptible. Removing or re-adding the class restarts them from frame 0. Use keyframes only for one-shot effects such as a loading spinner.
- Web Animations API (WAAPI) gives control: `anim.reverse()` flips direction from the current position, `anim.pause()` and `anim.play()` also work.
- Never gate input on `anim.finished` or `transitionend`. Keep buttons clickable at all times.
- Before starting a fresh WAAPI animation on an element that is already animating, freeze its visible state with `commitStyles()`, then `cancel()` the old one. The example below does this with `retarget()`.
- Duration `200-400ms` for UI. Reduced motion: duration `0`, or `transition: none`. Input must still work.

```html
<button class="dt-btn" id="dtDrawerBtn" type="button">Toggle drawer</button>
<aside class="dt-drawer" id="dtDrawer">
  <p>Drawer content</p>
</aside>

<div class="dt-track">
  <div class="dt-pill" id="dtPill">Click me</div>
</div>
```

```css
.dt-btn {
  padding: 8px 14px;
  font: inherit;
  cursor: pointer;
}

/* CSS transition: toggling mid-slide reverses from the current position */
.dt-drawer {
  position: fixed;
  top: 0;
  right: 0;
  width: 320px;
  height: 100vh;
  padding: 24px;
  background: #fff;
  box-shadow: -8px 0 24px rgba(0, 0, 0, 0.12);
  transform: translateX(100%);
  transition: transform 260ms cubic-bezier(0.2, 0.7, 0.2, 1);
}

.dt-drawer.dt-open {
  transform: translateX(0);
}

.dt-track {
  margin-top: 24px;
}

.dt-pill {
  width: 160px;
  padding: 12px;
  text-align: center;
  color: #fff;
  background: #2b6cb0;
  border-radius: 999px;
  cursor: pointer;
  user-select: none;
}

@media (prefers-reduced-motion: reduce) {
  .dt-drawer {
    transition: none;
  }
}
```

```js
// Drawer: plain CSS transition. Toggling mid-slide reverses it smoothly.
const drawerBtn = document.getElementById('dtDrawerBtn');
const drawer = document.getElementById('dtDrawer');

drawerBtn.addEventListener('click', () => {
  drawer.classList.toggle('dt-open');
});

// WAAPI pill: first click plays forward, later clicks reverse from the current position.
const pill = document.getElementById('dtPill');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const slide = pill.animate(
  [{ transform: 'translateX(0px)' }, { transform: 'translateX(160px)' }],
  { duration: reduceMotion ? 0 : 400, easing: 'ease-in-out', fill: 'both' }
);
slide.pause();

let started = false;
pill.addEventListener('click', () => {
  if (!started) {
    started = true;
    slide.play();     // first click: go forward
  } else {
    slide.reverse();  // any later click: flip direction from the current frame
  }
});

// Use this when you start a NEW animation on an element that may still be animating.
// Freeze the visible state, cancel the old animation, then animate from the frozen value.
function retarget(el, transform, ms) {
  el.getAnimations().forEach((a) => {
    a.commitStyles();
    a.cancel();
  });
  return el.animate([{}, { transform }], { duration: ms, easing: 'ease-out', fill: 'forwards' });
}
```

**Check:** Click "Toggle drawer" twice fast: the drawer should turn around mid-slide, not finish first. Click the pill three times quickly: each click reverses from where the pill is. In DevTools, set the Animations panel to 10% speed and repeat: the reversal should still start from the current position. Confirm the button stays clickable during animation. Reduced motion: the drawer snaps, the pill jumps (duration 0), and both still respond to clicks.

## Shared element transition
**What:** One element visibly flies and resizes into its new place on the next screen, like a thumbnail that grows into a full photo. The browser handles the morph.
**Why it matters:** The user keeps track of what they tapped. The new screen feels like the same object, not a random swap.
**Do it:**
- Use the View Transitions API: `document.startViewTransition(() => updateDOM())`.
- Give the matching element the same `view-transition-name`, for example `hero-img`. The name must be unique on the page at any moment. Set it on the old element before the call (the old state is captured then), and remove it from the old element inside the update callback before setting it on the new element.
- Duration `300ms`: `::view-transition-group(hero-img) { animation-duration: 300ms; }`. Keep it between `200` and `400ms`.
- Feature-detect and fall back: `if (!document.startViewTransition) { updateDOM(); return; }`.
- Cross-document (multi-page sites): add `@view-transition { navigation: auto; }` to both pages and use the same name on the thumbnail and the detail image. Same origin only.
- Reduced motion: skip the transition (call `updateDOM()` directly) or disable the pseudo-element animations.

```html
<main>
  <section id="dtGrid" class="dt-grid">
    <button class="dt-card" type="button" data-id="1" style="--c:#c2410c">Card one</button>
    <button class="dt-card" type="button" data-id="2" style="--c:#0f766e">Card two</button>
    <button class="dt-card" type="button" data-id="3" style="--c:#1d4ed8">Card three</button>
  </section>

  <section id="dtDetail" hidden>
    <button class="dt-back" id="dtBack" type="button">Back</button>
    <div class="dt-hero" id="dtHero">
      <h2>Detail</h2>
    </div>
  </section>
</main>
```

```css
[hidden] {
  display: none !important;
}

.dt-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
}

.dt-card {
  height: 160px;
  padding: 16px;
  font: inherit;
  font-size: 18px;
  color: #fff;
  text-align: left;
  background: var(--c);
  border: 0;
  border-radius: 12px;
  cursor: pointer;
}

.dt-hero {
  height: 70vh;
  padding: 24px;
  color: #fff;
  background: var(--c);
  border-radius: 16px;
}

.dt-back {
  margin-bottom: 12px;
  padding: 8px 14px;
  font: inherit;
  cursor: pointer;
}

/* only the element carrying the name morphs */
.dt-card.dt-morph,
.dt-hero.dt-morph {
  view-transition-name: hero-img;
}

::view-transition-group(hero-img) {
  animation-duration: 300ms;
}

@media (prefers-reduced-motion: reduce) {
  ::view-transition-group(*),
  ::view-transition-old(*),
  ::view-transition-new(*) {
    animation: none !important;
  }
}
```

```js
const grid = document.getElementById('dtGrid');
const detail = document.getElementById('dtDetail');
const hero = document.getElementById('dtHero');
const backBtn = document.getElementById('dtBack');
const reduceVT = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let activeCard = null;

function runTransition(updateDOM) {
  if (!document.startViewTransition || reduceVT) {
    updateDOM();
    return;
  }
  document.startViewTransition(() => updateDOM());
}

function openDetail(card) {
  const color = getComputedStyle(card).getPropertyValue('--c').trim();
  // The old state must already carry the name when the transition starts.
  card.classList.add('dt-morph');

  runTransition(() => {
    card.classList.remove('dt-morph');   // free the name for the new state
    hero.style.setProperty('--c', color);
    hero.classList.add('dt-morph');
    grid.hidden = true;
    detail.hidden = false;
    backBtn.focus();
  });
}

function closeDetail() {
  runTransition(() => {
    hero.classList.remove('dt-morph');
    detail.hidden = true;
    grid.hidden = false;
    activeCard.classList.add('dt-morph');
    activeCard.focus();
  });
}

grid.addEventListener('click', (e) => {
  const card = e.target.closest('.dt-card');
  if (!card) return;
  activeCard = card;
  openDetail(card);
});

backBtn.addEventListener('click', closeDetail);
```

Cross-document version (two pages, same origin):

```html
<!-- list.html -->
<a href="detail.html">
  <img src="cover.jpg" alt="Cover" width="160" style="view-transition-name: hero-img">
</a>

<!-- detail.html -->
<img src="cover.jpg" alt="Cover" width="640" style="view-transition-name: hero-img">
```

```css
/* on both pages */
@view-transition {
  navigation: auto;
}

::view-transition-group(hero-img) {
  animation-duration: 300ms;
}
```

**Check:** Click a card: the card should grow into the detail panel with the same colour. Open DevTools console and run `document.querySelectorAll('.dt-morph').length` during a transition: it must never exceed 1 per state, and the console must show no "unique name" error. Click Back: the panel should shrink back into the card and focus returns to that card. Test in a Chromium-based browser (same-document and cross-document are supported); check MDN for other browsers. In a browser without the API, the same clicks should switch views instantly with no error. Reduced motion: switch is instant.
