# Interaction terms

Six interaction design terms, each explained in plain words and turned into working HTML, CSS and JS that an agent can copy.

## Touch target
**What:** The area of a control that responds to a tap or click. Fingers are big, so the area has to be big too.
**Why it matters:** Small targets cause missed taps and fail accessibility rules.
**Do it:**
- Minimum 44x44 CSS px (Apple HIG), 48x48 dp (Material). WCAG 2.2 AA floor is 24x24 CSS px.
- Keep at least 8px between adjacent targets.
- Keep the visual small, but enlarge the hit area with a `::before` at `inset: -10px` (24px glyph + 2x10px = 44px).

```html
<div class="dt-toolbar" role="toolbar" aria-label="Item actions">
  <button class="dt-icon-btn" type="button" aria-label="Edit">
    <svg class="dt-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
    </svg>
  </button>
  <button class="dt-icon-btn" type="button" aria-label="Delete">
    <svg class="dt-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </svg>
  </button>
</div>
```

```css
.dt-toolbar {
  display: flex;
  align-items: center;
  gap: 28px; /* 24px glyph + 10px hit padding on each side = 44px; 28px gap leaves 8px between hit areas */
}
.dt-icon-btn {
  position: relative;
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}
.dt-icon-btn::before {
  content: "";
  position: absolute;
  inset: -10px; /* invisible hit area, 44x44 total */
}
.dt-icon-btn:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 4px;
}
.dt-glyph {
  display: block;
  width: 24px;
  height: 24px;
}
.dt-btn {
  min-width: 44px;
  min-height: 44px;
  padding: 10px 16px;
}
```

**Check:**
- Chrome DevTools > Rendering > "Show hit-test borders": the 44x44 hit area must be visible around each icon.
- Audit snippet (dev console). Icon buttons with a `::before` are expected to be flagged by visual box size; other flags are real problems.
```js
document.querySelectorAll('button, a[href], input, select, textarea, [role="button"]').forEach((el) => {
  const r = el.getBoundingClientRect();
  if (r.width < 44 || r.height < 44) {
    console.warn('small box:', el, Math.round(r.width) + 'x' + Math.round(r.height));
  }
});
```
- On a phone, tap each control with a thumb; no mis-taps onto neighbours.

## Safe area
**What:** The part of the screen not covered by notches, rounded corners, the camera hole or the home indicator bar. Content must stay inside the safe part.
**Why it matters:** Buttons hidden under the notch or home bar cannot be tapped.
**Do it:**
- Add `viewport-fit=cover` to the viewport meta tag, otherwise `env()` returns 0.
- Pad edges with at least 16px plus the inset: `max(16px, env(safe-area-inset-left))`.
- Fixed bottom bars: `padding-bottom: calc(12px + env(safe-area-inset-bottom))`.
- Use `100dvh` (with `100vh` fallback) for full-screen height. `100vh` on iOS Safari is taller than the visible area.
- Give scrolling content bottom padding equal to bar height + inset so the last item is not hidden.

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">

<main class="dt-page">
  <p>Content</p>
</main>

<nav class="dt-bottom-bar" aria-label="Main">
  <button class="dt-btn" type="button">Home</button>
  <button class="dt-btn" type="button">Search</button>
</nav>
```

```css
.dt-page {
  min-height: 100vh;
  min-height: 100dvh;
  padding-top: max(16px, env(safe-area-inset-top));
  padding-right: max(16px, env(safe-area-inset-right));
  padding-left: max(16px, env(safe-area-inset-left));
  padding-bottom: calc(88px + env(safe-area-inset-bottom)); /* ~bar height + inset */
}
.dt-bottom-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  justify-content: space-around;
  gap: 8px;
  padding: 12px 16px;
  padding-bottom: calc(12px + env(safe-area-inset-bottom));
  padding-left: max(16px, env(safe-area-inset-left));
  padding-right: max(16px, env(safe-area-inset-right));
  background: #fff;
  border-top: 1px solid #d1d5db;
}
```

**Check:**
- On a notched iPhone or Android device: the bottom bar sits above the home indicator, the header clears the notch, and rotating to landscape keeps buttons clear of the side cutouts.
- On desktop the insets are 0, so the rules do nothing there. That is expected.
- Computed style: `getComputedStyle(document.querySelector('.dt-bottom-bar')).paddingBottom` must be at least 12px on a notched device.

## Affordance
**What:** The look of a control that tells you what it does: a button looks pressable, a link looks clickable, a text box looks typeable.
**Why it matters:** If it looks clickable and is not, or the reverse, people guess and get stuck.
**Do it:**
- Buttons: filled or outlined with a border and a background that contrasts with the page. Use a hover and pressed state and a visible focus ring.
- Links: coloured and underlined.
- Inputs: visible border and white background.
- Signifiers: chevron for dropdowns, grip icon for drag, `x` for dismiss.
- `cursor: pointer` only on `a[href]`, `button` and other real controls.
- Disabled: `disabled` attribute, muted colour, `cursor: not-allowed`. Do not hide disabled controls people need to see.
- Never style plain text, cards or headings like buttons.

```html
<button class="dt-btn" type="button">Save</button>
<a class="dt-link" href="/help">Help page</a>
<input class="dt-input" type="email" aria-label="Email">
<button class="dt-btn" type="button" disabled>Submit</button>
<p>Plain text. Not clickable, so it has no button or link style.</p>
```

```css
.dt-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 10px 18px;
  border: 1px solid #1d4ed8;
  border-radius: 8px;
  background: #2563eb;
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.dt-btn:hover { background: #1d4ed8; }
.dt-btn:active { transform: translateY(1px); }
.dt-btn:focus-visible {
  outline: 3px solid #93c5fd;
  outline-offset: 2px;
}
.dt-btn:disabled {
  background: #e5e7eb;
  border-color: #d1d5db;
  color: #6b7280;
  cursor: not-allowed;
}
.dt-link {
  color: #1d4ed8;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.dt-link:hover { text-decoration-thickness: 2px; }
.dt-input {
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid #9ca3af;
  border-radius: 8px;
  background: #fff;
  font: inherit;
}
.dt-input:focus-visible {
  outline: 3px solid #93c5fd;
  border-color: #2563eb;
}
```

**Check:**
- Press Tab through the page: every stop shows a visible focus ring, and nothing that looks like a button is skipped.
- Squint or look at a screenshot: everything that looks pressable is a real control, and every real control looks pressable.
- Hover each element: `cursor: pointer` appears only on links and buttons.

## Combobox
**What:** A text box that shows a list of suggestions as you type. You can type, arrow through the list, and pick one.
**Why it matters:** It is faster than a long dropdown and keeps free text possible. Screen readers need the right roles to announce it.
**Do it:**
- Follow the WAI-ARIA combobox pattern: `input role="combobox"`, `aria-expanded`, `aria-controls` pointing at the listbox, `aria-autocomplete="list"`, `aria-activedescendant` pointing at the highlighted option id.
- Listbox: `ul role="listbox"`, options: `li role="option"` with `aria-selected`.
- Keys: ArrowDown/ArrowUp move (wrap around), Enter picks the highlighted option, Escape closes, Tab/blur closes.
- Filter case-insensitively by substring. Cap to about 8 results.
- Option height at least 44px for touch.
- Clicking an option: use `mousedown` with `preventDefault()` so the input keeps focus and does not blur before the click lands.
- If styling does not matter, skip the JS: `<input list="fruits"><datalist id="fruits"><option value="Apple"></datalist>` gives a native combobox.

```html
<div class="dt-combobox">
  <label for="dt-fruit">Fruit</label>
  <input id="dt-fruit" class="dt-combobox-input" type="text" role="combobox"
         aria-expanded="false" aria-controls="dt-fruit-list" aria-autocomplete="list"
         autocomplete="off">
  <ul id="dt-fruit-list" class="dt-combobox-list" role="listbox" aria-label="Fruit suggestions" hidden></ul>
</div>
```

```css
.dt-combobox { position: relative; display: grid; gap: 4px; max-width: 320px; }
.dt-combobox-input {
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid #9ca3af;
  border-radius: 8px;
  font: inherit;
}
.dt-combobox-input:focus-visible { outline: 3px solid #93c5fd; border-color: #2563eb; }
.dt-combobox-list {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  z-index: 10;
  margin: 4px 0 0;
  padding: 4px 0;
  list-style: none;
  max-height: 240px;
  overflow-y: auto;
  background: #fff;
  border: 1px solid #9ca3af;
  border-radius: 8px;
}
.dt-combobox-list[hidden] { display: none; }
.dt-combobox-option {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 0 12px;
  cursor: pointer;
}
.dt-combobox-option[aria-selected="true"] { background: #dbeafe; }
```

```js
(() => {
  const FRUITS = ['Apple', 'Apricot', 'Banana', 'Blackberry', 'Blueberry', 'Cherry', 'Coconut',
    'Fig', 'Grape', 'Grapefruit', 'Kiwi', 'Lemon', 'Lime', 'Mango', 'Melon', 'Orange',
    'Papaya', 'Peach', 'Pear', 'Pineapple', 'Plum', 'Raspberry'];
  const input = document.getElementById('dt-fruit');
  const list = document.getElementById('dt-fruit-list');
  let matches = [];
  let active = -1;

  const setOpen = (show) => {
    list.hidden = !show;
    input.setAttribute('aria-expanded', String(show));
    if (!show) {
      active = -1;
      input.removeAttribute('aria-activedescendant');
    }
  };
  const setActive = (i) => {
    active = i;
    [...list.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === i)));
    if (i >= 0) {
      input.setAttribute('aria-activedescendant', list.children[i].id);
      list.children[i].scrollIntoView({ block: 'nearest' });
    }
  };
  const choose = (i) => {
    input.value = matches[i];
    setOpen(false);
  };
  const render = () => {
    const q = input.value.trim().toLowerCase();
    matches = FRUITS.filter((f) => f.toLowerCase().includes(q)).slice(0, 8);
    active = -1;
    list.innerHTML = '';
    matches.forEach((name, i) => {
      const li = document.createElement('li');
      li.id = 'dt-fruit-opt-' + i;
      li.className = 'dt-combobox-option';
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.textContent = name;
      li.addEventListener('mousedown', (e) => { e.preventDefault(); choose(i); });
      list.appendChild(li);
    });
    setOpen(matches.length > 0);
  };

  input.addEventListener('input', render);
  input.addEventListener('blur', () => setOpen(false));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) render();
      const n = matches.length;
      if (n === 0) return;
      const down = e.key === 'ArrowDown';
      setActive(down ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1));
    } else if (e.key === 'Enter' && !list.hidden && active >= 0) {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault();
      setOpen(false);
    }
  });
})();
```

**Check:**
- Click into the input, type `ap`: Apple, Apricot, Grapefruit, Papaya appear.
- ArrowDown/ArrowUp highlight rows and wrap at both ends; `aria-activedescendant` updates in DevTools.
- Enter fills the field; Escape closes; clicking outside closes; clicking an option fills the field.
- VoiceOver/NVDA announces "combobox", the expanded state and the highlighted option.

## Optimistic update
**What:** Show the result of an action right away, send the real request in the background, and undo the change if the request fails.
**Why it matters:** The app feels instant. Users only wait when something really went wrong.
**Do it:**
- Update the UI first, then call the server.
- On failure, restore the previous state and show a message.
- Block double submission while a request is pending (`busy` flag). Use `aria-disabled` rather than `disabled` so focus is not lost.
- Announce the rollback with `role="status"` / `aria-live="polite"`.
- Keep the message text plain and say what happened and what to do.

```html
<button id="dt-like" class="dt-like" type="button" aria-pressed="false">
  <span aria-hidden="true">&#9829;</span>
  <span>Like</span>
  <span id="dt-like-count">12</span>
</button>
<p id="dt-msg" class="dt-status" role="status" aria-live="polite"></p>
```

```css
.dt-like {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  min-width: 44px;
  padding: 10px 16px;
  border: 1px solid #9ca3af;
  border-radius: 999px;
  background: #fff;
  color: #111827;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.dt-like[aria-pressed="true"] {
  background: #be123c;
  border-color: #be123c;
  color: #fff;
}
.dt-like[aria-disabled="true"] {
  cursor: progress;
  opacity: 0.7;
}
.dt-like:focus-visible {
  outline: 3px solid #93c5fd;
  outline-offset: 2px;
}
.dt-status {
  min-height: 1.5em;
  color: #b91c1c;
  font-size: 0.9rem;
}
```

```js
(() => {
  const btn = document.getElementById('dt-like');
  const countEl = document.getElementById('dt-like-count');
  const msgEl = document.getElementById('dt-msg');
  let liked = false;
  let count = 12;
  let busy = false;

  // Fake server call: fails about 30% of the time.
  const save = (value) => new Promise((resolve, reject) => {
    setTimeout(() => {
      if (Math.random() < 0.3) reject(new Error('Server error'));
      else resolve(value);
    }, 800);
  });

  const render = () => {
    countEl.textContent = String(count);
    btn.setAttribute('aria-pressed', String(liked));
  };

  btn.addEventListener('click', async () => {
    if (busy) return; // block double submission
    busy = true;
    btn.setAttribute('aria-disabled', 'true');
    const before = { liked, count };
    liked = !liked; // 1. show result now
    count += liked ? 1 : -1;
    render();
    msgEl.textContent = '';
    try {
      await save(liked); // 2. send request
    } catch {
      liked = before.liked; // 3. roll back
      count = before.count;
      render();
      msgEl.textContent = 'Could not save. Your like was undone. Please try again.';
    } finally {
      busy = false;
      btn.removeAttribute('aria-disabled');
    }
  });

  render();
})();
```

**Check:**
- Click Like: the count changes at once, before the 800ms delay ends.
- Run it 10 times: about 3 rollbacks; each rollback restores the old count and shows the message.
- Click twice fast: only one request is made (Network panel), and the second click is ignored while pending.
- The message is announced by a screen reader on rollback.

## Progressive disclosure
**What:** Show the things most people need first, and put the rest behind a click.
**Why it matters:** Fewer choices on screen means faster decisions. Rarely used options stay available without cluttering the page.
**Do it:**
- Show the primary fields and actions by default. Hide roughly the less-used 10-20%.
- Do not hide anything people need often, and never hide required fields or errors.
- Keep one level of disclosure. Name the hidden part clearly ("Advanced settings", not "More").
- Use native `<details>/<summary>` when possible. Its summary is a 44px-high target.
- Custom toggles: a `button` with `aria-expanded`, `aria-controls` pointing at the panel, and the panel with `hidden`.
- Rotating marker: 200ms transition, removed under `prefers-reduced-motion`.

```html
<details class="dt-disclosure">
  <summary>Show more details</summary>
  <div class="dt-disclosure-body">
    <p>Rarely needed information.</p>
  </div>
</details>

<button class="dt-toggle" type="button" aria-expanded="false" aria-controls="dt-advanced">
  Advanced settings
</button>
<div id="dt-advanced" class="dt-advanced" hidden>
  <label><input type="checkbox"> Enable beta features</label>
</div>
```

```css
.dt-disclosure {
  border: 1px solid #d1d5db;
  border-radius: 8px;
}
.dt-disclosure > summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  padding: 10px 14px;
  list-style: none;
  cursor: pointer;
}
.dt-disclosure > summary::-webkit-details-marker { display: none; }
.dt-disclosure > summary::after {
  content: "";
  width: 8px;
  height: 8px;
  border-right: 2px solid currentColor;
  border-bottom: 2px solid currentColor;
  transform: rotate(45deg);
  transition: transform 200ms ease;
}
.dt-disclosure[open] > summary::after { transform: rotate(225deg); }
.dt-disclosure > summary:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}
.dt-disclosure-body { padding: 0 14px 14px; }

.dt-toggle {
  min-height: 44px;
  padding: 10px 14px;
  border: 1px solid #9ca3af;
  border-radius: 8px;
  background: #fff;
  font: inherit;
  cursor: pointer;
}
.dt-toggle[aria-expanded="true"] { background: #f3f4f6; }
.dt-toggle:focus-visible { outline: 3px solid #93c5fd; outline-offset: 2px; }
.dt-advanced { margin-top: 8px; padding: 12px; border-left: 3px solid #d1d5db; }
.dt-advanced[hidden] { display: none; }

@media (prefers-reduced-motion: reduce) {
  .dt-disclosure > summary::after { transition: none; }
}
```

```js
(() => {
  const toggle = document.querySelector('.dt-toggle');
  const panel = document.getElementById('dt-advanced');
  toggle.addEventListener('click', () => {
    const expand = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(expand));
    panel.hidden = !expand;
  });
})();
```

**Check:**
- Tab to each summary or toggle; Enter and Space open and close it.
- The marker rotates on open; with reduced motion on (DevTools > Rendering > Emulate prefers-reduced-motion) it switches without animation.
- Screen reader announces "expanded"/"collapsed".
- Nothing needed for the main task is inside a closed section.
