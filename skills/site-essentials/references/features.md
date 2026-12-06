# Site essentials: code

Plain HTML/CSS/JS. Adapt to the project's framework and design tokens; keep the behaviour.

## 1. Dark mode toggle

```html
<script>/* in <head>, before CSS paints: no flash */
(() => { const t = localStorage.getItem('theme'); if (t) document.documentElement.dataset.theme = t; })();
</script>
<button class="theme-toggle" type="button" aria-pressed="false">Dark mode</button>
```

```css
:root { color-scheme: light dark; --bg: #fbfaf7; --fg: #1b1b1b; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg: #141414; --fg: #eeeae2; } }
:root[data-theme="dark"] { --bg: #141414; --fg: #eeeae2; color-scheme: dark; }
:root[data-theme="light"] { color-scheme: light; }
body { background: var(--bg); color: var(--fg); }
```

```js
const tbtn = document.querySelector('.theme-toggle');
const isDark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
const syncToggle = () => tbtn.setAttribute('aria-pressed', String(isDark()));
tbtn.addEventListener('click', () => { const next = isDark() ? 'light' : 'dark'; document.documentElement.dataset.theme = next; localStorage.setItem('theme', next); syncToggle(); });
syncToggle();
```

## 2. Announcement banner

```html
<div class="banner" data-id="2026-12-sale" role="region" aria-label="Announcement">
  <p>Winter sale: 20 % off until 31 December. <a href="/sale">See offers</a></p>
  <button type="button" class="banner-close" aria-label="Close announcement">×</button>
</div>
```

```css
.banner { display: flex; align-items: center; justify-content: center; gap: 12px; padding: 8px 48px; position: relative; font-size: 14px; }
.banner-close { position: absolute; right: 8px; width: 44px; height: 44px; background: none; border: 0; font-size: 20px; cursor: pointer; }
```

```js
document.querySelectorAll('.banner').forEach((b) => {
  const key = 'banner-closed-' + b.dataset.id;
  if (localStorage.getItem(key)) return b.remove();
  b.querySelector('.banner-close').addEventListener('click', () => { localStorage.setItem(key, '1'); b.remove(); });
});
```

## 3. Site search

```html
<form role="search" class="search" action="/search">
  <label for="q" class="sr-only">Search</label>
  <input id="q" name="q" type="search" placeholder="Search (press /)" autocomplete="off" aria-controls="search-results" aria-expanded="false">
  <ul id="search-results" role="listbox" hidden></ul>
</form>
```

```js
const q = document.getElementById('q'), list = document.getElementById('search-results');
let t, items = [];            // items: [{ title, url }] from a JSON index, e.g. fetch('/search-index.json')
fetch('/search-index.json').then((r) => r.json()).then((d) => { items = d; }).catch(() => {});
addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
  if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); q.focus(); }
});
q.addEventListener('input', () => {
  clearTimeout(t);
  t = setTimeout(() => {
    const s = q.value.trim().toLowerCase();
    if (!s) { list.hidden = true; q.setAttribute('aria-expanded', 'false'); return; }
    const hits = items.filter((i) => i.title.toLowerCase().includes(s)).slice(0, 8);
    list.innerHTML = '';
    if (!hits.length) { const li = document.createElement('li'); li.textContent = `No results for "${q.value}". Try a shorter word.`; list.append(li); }
    for (const h of hits) { const li = document.createElement('li'); li.setAttribute('role', 'option'); const a = document.createElement('a'); a.href = h.url; a.textContent = h.title; li.append(a); list.append(li); }
    list.hidden = false; q.setAttribute('aria-expanded', 'true');
  }, 200);
});
```

Text goes in with `textContent` (never `innerHTML` with user input). For big sites use a real index (Pagefind for
static sites, the backend's search otherwise).

## 4. Back to top button

```html
<a href="#top" class="to-top" aria-label="Back to top" hidden>↑</a>
```

```css
html { scroll-behavior: smooth; }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
.to-top { position: fixed; right: 16px; bottom: 16px; width: 48px; height: 48px; display: grid; place-items: center; border-radius: 50%; }
```

```js
const toTop = document.querySelector('.to-top');   // not `top`: that is window.top
addEventListener('scroll', () => { toTop.hidden = scrollY < innerHeight * 2; }, { passive: true });
// <body id="top" tabindex="-1"> or the skip target: following #top moves focus there as well
```

## 5. Mobile menu

```html
<button class="menu-btn" aria-expanded="false" aria-controls="site-menu">Menu</button>
<nav id="site-menu" class="menu" hidden><a href="/">Home</a><a href="/work">Work</a><a href="/contact">Contact</a></nav>
```

```css
.menu { position: fixed; inset: 56px 0 0 0; background: var(--bg, #fff); display: flex; flex-direction: column; padding: 16px; overflow-y: auto; }
.menu a { min-height: 48px; display: flex; align-items: center; font-size: 18px; }
@media (min-width: 900px) { .menu-btn { display: none; } .menu, .menu[hidden] { position: static; display: flex; flex-direction: row; gap: 24px; } }
body.menu-open { overflow: hidden; }
```

```js
const mbtn = document.querySelector('.menu-btn'), menu = document.getElementById('site-menu');
const setMenu = (open) => {
  mbtn.setAttribute('aria-expanded', String(open)); menu.hidden = !open; document.body.classList.toggle('menu-open', open);
  if (open) menu.querySelector('a')?.focus(); else mbtn.focus();
};
mbtn.addEventListener('click', () => setMenu(mbtn.getAttribute('aria-expanded') !== 'true'));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && mbtn.getAttribute('aria-expanded') === 'true') setMenu(false); });
```

## 6. Loading states

```css
.skeleton { background: linear-gradient(90deg, #0000000d 25%, #0000001a 50%, #0000000d 75%); background-size: 200% 100%;
  animation: sk 1.2s linear infinite; border-radius: 6px; }
@keyframes sk { to { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { .skeleton { animation: none; } }
```

```js
// show the loading UI only if the work takes longer than 300 ms (no flicker for fast responses)
async function withLoading(region, work) {
  const timer = setTimeout(() => { region.setAttribute('aria-busy', 'true'); region.classList.add('is-loading'); }, 300);
  try { return await work(); } finally { clearTimeout(timer); region.removeAttribute('aria-busy'); region.classList.remove('is-loading'); }
}
```

## 7. Hover and focus states

```css
a, button { transition: color 150ms, background-color 150ms, border-color 150ms; }
@media (hover: hover) { .btn:hover { background: color-mix(in srgb, var(--accent, #2f6fdb) 88%, black); } }
.btn:active { transform: translateY(1px); }
:focus-visible { outline: 2px solid var(--focus, #2f6fdb); outline-offset: 2px; }
.btn:disabled, .btn[aria-disabled="true"] { opacity: 0.5; cursor: not-allowed; }
```

## 8. Scroll progress bar

```html
<div class="progress" aria-hidden="true"></div>
```

```css
.progress { position: fixed; inset: 0 0 auto 0; height: 3px; background: var(--accent, #2f6fdb); transform-origin: 0 50%; transform: scaleX(0); z-index: 50; }
@supports (animation-timeline: scroll()) { .progress { animation: progress linear both; animation-timeline: scroll(root); } @keyframes progress { to { transform: scaleX(1); } } }
```

```js
if (!CSS.supports('animation-timeline: scroll()')) {
  const bar = document.querySelector('.progress');
  addEventListener('scroll', () => { const max = document.documentElement.scrollHeight - innerHeight; bar.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`; }, { passive: true });
}
```

## 9. Print stylesheet

```css
@media print {
  nav, header .menu-btn, .banner, .to-top, .floating-contact, .progress, video, iframe, button { display: none !important; }
  body { background: #fff !important; color: #000 !important; font-size: 11pt; }
  a { color: #000; text-decoration: underline; }
  article a[href^="http"]::after { content: " (" attr(href) ")"; font-size: 9pt; word-break: break-all; }
  img, table, figure, pre, blockquote { break-inside: avoid; }
  h1, h2, h3 { break-after: avoid; }
}
```

## 10. Sticky header

```html
<header class="site-header"><a href="/" class="logo">Brand</a><!-- nav, menu button, search --></header>
```

```css
.site-header { position: sticky; top: 0; z-index: 40; height: 56px; background: var(--bg, #fff); transition: transform 250ms cubic-bezier(0.22, 1, 0.36, 1); }
.site-header.hide { transform: translateY(-100%); }
html { scroll-padding-top: 64px; }   /* header height + a little air: anchors land below the header */
@media (min-width: 900px) { .site-header { height: 64px; } html { scroll-padding-top: 72px; } }
```

```js
// optional: hide on scroll down, show on scroll up; never hide while focus is inside the header
let lastY = scrollY; const hdr = document.querySelector('.site-header');
addEventListener('scroll', () => {
  const y = scrollY;
  if (Math.abs(y - lastY) < 8) return;                    // same position / jitter: keep the current state
  const down = y > lastY && y > 200;
  hdr.classList.toggle('hide', down && !hdr.contains(document.activeElement));
  lastY = y;
}, { passive: true });
```

## 11. Skip to content link

```html
<a class="skip" href="#main">Skip to content</a>
<main id="main" tabindex="-1">…</main>
```

```css
.skip { position: absolute; left: 8px; top: -100px; z-index: 100; padding: 8px 12px; background: #000; color: #fff; }
.skip:focus { top: 8px; }
```

## 12. Password visibility toggle

```html
<div class="pw">
  <label for="pw">Password</label>
  <input id="pw" type="password" autocomplete="current-password">
  <button type="button" class="pw-toggle" aria-controls="pw" aria-pressed="false">Show</button>
</div>
```

```js
document.querySelectorAll('.pw-toggle').forEach((b) => b.addEventListener('click', () => {
  const input = document.getElementById(b.getAttribute('aria-controls'));
  const show = input.type === 'password', pos = input.selectionStart;
  input.type = show ? 'text' : 'password';
  b.textContent = show ? 'Hide' : 'Show'; b.setAttribute('aria-pressed', String(show));
  input.focus(); if (pos !== null) input.setSelectionRange(pos, pos);
}));
```

## 13. UTM tracking

```js
// first-touch: keep the first campaign of the session; only after the user consented to analytics
function captureUtm(hasConsent) {
  const url = new URL(location.href), keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  const found = Object.fromEntries(keys.filter((k) => url.searchParams.has(k)).map((k) => [k, url.searchParams.get(k).slice(0, 100)]));
  if (!Object.keys(found).length) return;
  if (hasConsent && !sessionStorage.getItem('utm')) sessionStorage.setItem('utm', JSON.stringify(found));
  keys.forEach((k) => url.searchParams.delete(k));
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);   // clean URL for sharing
}
function attachUtm(form) {
  const utm = JSON.parse(sessionStorage.getItem('utm') || '{}');
  for (const [k, v] of Object.entries(utm)) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; form.append(i); }
}
```

## 14. Form validation

```html
<form class="vform" novalidate>
  <div class="field">
    <label for="email">E-mail</label>
    <input id="email" name="email" type="email" required autocomplete="email" aria-describedby="email-err">
    <p id="email-err" class="err" hidden></p>
  </div>
  <button>Send</button>
</form>
```

```js
function validateField(input) {
  const err = document.getElementById(input.getAttribute('aria-describedby'));
  const msg = input.validity.valueMissing ? 'Please fill this in.' : input.validity.typeMismatch ? 'This does not look like a valid address (name@example.com).' : input.validationMessage;
  input.setAttribute('aria-invalid', String(!input.validity.valid));
  err.textContent = input.validity.valid ? '' : msg; err.hidden = input.validity.valid;
  return input.validity.valid;
}
document.querySelectorAll('.vform').forEach((f) => {
  f.querySelectorAll('input, select, textarea').forEach((i) => {
    i.addEventListener('blur', () => validateField(i));
    i.addEventListener('input', () => { if (i.getAttribute('aria-invalid') === 'true') validateField(i); });   // re-check only after a first error
  });
  f.addEventListener('submit', (e) => {
    const bad = [...f.querySelectorAll('input, select, textarea')].filter((i) => !validateField(i));
    if (bad.length) { e.preventDefault(); bad[0].focus(); }
  });
});
```

## 15. Form success state

```js
async function submitForm(form) {
  const btn = form.querySelector('button[type="submit"], button:not([type])');
  btn.disabled = true; btn.textContent = 'Sending…';
  try {
    const r = await fetch(form.action, { method: 'POST', body: new FormData(form) });
    if (!r.ok) throw new Error(r.status);
    const ok = document.createElement('div');
    ok.className = 'form-success'; ok.tabIndex = -1; ok.setAttribute('role', 'status');
    ok.innerHTML = '<h2>Thanks, message sent.</h2><p>We will reply within 2 working days to the e-mail you entered.</p><a href="/">Back to the homepage</a>';
    form.replaceWith(ok); ok.focus();
  } catch {
    btn.disabled = false; btn.textContent = 'Send';
    let e = form.querySelector('.form-error');
    if (!e) { e = document.createElement('p'); e.className = 'form-error'; e.setAttribute('role', 'alert'); form.prepend(e); }
    e.textContent = 'Sending failed. Your text is still here, please try again.';
  }
}
```

## 16. Confirmation modal

```html
<dialog id="confirm-delete" aria-labelledby="cd-title">
  <h2 id="cd-title">Delete project "Atlas"?</h2>
  <p>This removes all 24 files. It cannot be undone.</p>
  <form method="dialog"><button value="cancel" autofocus>Cancel</button><button value="delete" class="danger">Delete project</button></form>
</dialog>
```

```js
function confirmAction(dialog) {
  return new Promise((resolve) => { dialog.showModal(); dialog.addEventListener('close', () => resolve(dialog.returnValue === 'delete'), { once: true }); });
}
// if (await confirmAction(document.getElementById('confirm-delete'))) deleteProject();
```

`autofocus` on Cancel = the safe default; Esc closes with `returnValue` unchanged (not "delete"). Reset
`dialog.returnValue = ''` before each `showModal()` when reusing the dialog.

## 17. Last updated date

```html
<p class="updated">Updated <time datetime="2026-12-06">6 December 2026</time></p>
```

```js
document.querySelectorAll('time[datetime]').forEach((t) => {
  t.textContent = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: 'long' }).format(new Date(t.dateTime));
});
```

Generate the date at build time from the file's or CMS's real modification date, not `new Date()` at page load.

## 18. Expandable FAQ

```html
<section class="faq" aria-labelledby="faq-h">
  <h2 id="faq-h">Frequently asked questions</h2>
  <details name="faq"><summary>How long does delivery take?</summary><p>2–3 working days within the country.</p></details>
  <details name="faq"><summary>Can I return goods?</summary><p>Yes, within 30 days without giving a reason.</p></details>
</section>
```

```css
.faq summary { min-height: 48px; display: flex; align-items: center; justify-content: space-between; cursor: pointer; list-style: none; }
.faq summary::-webkit-details-marker { display: none; }
.faq summary::after { content: '+'; font-size: 1.4em; transition: transform 200ms; }
.faq details[open] summary::after { transform: rotate(45deg); }
```

`name="faq"` makes it an accordion (one open at a time) in current browsers; drop it to allow several open.

## 19. Floating contact button

```html
<a class="floating-contact" href="mailto:hello@example.com" aria-label="E-mail us">✉</a>
```

```css
.floating-contact { position: fixed; right: 16px; bottom: 16px; width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; z-index: 30;
  box-shadow: 0 6px 16px rgb(0 0 0 / 0.18); }
.to-top { bottom: 84px; }   /* stack with back-to-top instead of overlapping */
@media print { .floating-contact { display: none; } }
```

Hide it where a contact form is already on screen (`IntersectionObserver` on the form → `hidden`). Use a real
icon (SVG) instead of an emoji in production; keep the `aria-label`.
