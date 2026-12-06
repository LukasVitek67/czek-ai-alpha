---
name: site-essentials
description: Checklist and working code for the small features every good website needs - dark mode toggle, announcement banner, site search, back-to-top button, mobile menu, loading states, hover/focus states, scroll progress bar, print stylesheet, sticky header, skip to content link, password visibility toggle, UTM tracking, form validation, form success state, confirmation modal, last updated date, expandable FAQ, floating contact button. Use when building or finishing any website, or when the user asks for one of these features.
---

# Site essentials

Small features that separate a finished site from a template. Each: when it is needed, the rules, working code
(plain HTML/CSS/JS, adapt to the project's framework), and the common mistake.

**Building a site:** go through the list at the end ("Finish check") and add what fits the site. Not every site needs
all of them (a one-page portfolio does not need search), but every site needs: skip link, focus and hover states,
mobile menu (if it has navigation), form validation and success state (if it has forms), print stylesheet basics.

Detailed code for each feature: [references/features.md](references/features.md) (read the sections you need).

## The features (one-line rules)

1. **Dark mode toggle:** follow `prefers-color-scheme` by default; the toggle stores an explicit choice in
   `localStorage`; apply it before first paint (inline script in `<head>`) so the page does not flash; set
   `color-scheme` so form controls and scrollbars match; the toggle is a real `<button>` with `aria-pressed`.
2. **Announcement banner:** one short line at the very top, one link, closable; remember the dismissal per message
   (key by message id); never covers content (it is in the flow, not fixed over the header).
3. **Site search:** visible field (or button + `/` or Ctrl/Cmd+K shortcut) in the header; results as you type
   after 150–300 ms debounce; keyboard navigable; clear empty state ("No results for X" + suggestion).
4. **Back to top button:** only on long pages; appears after ~2 screens of scrolling; bottom-right, ≥ 44 px;
   respects reduced motion (instant jump); moves focus to the top (skip target), not just the scroll.
5. **Mobile menu:** a `<button aria-expanded aria-controls>` toggles the menu; focus moves into it; Esc closes and
   returns focus; body scroll locked while open; links ≥ 44 px tall; no hover-only submenus.
6. **Loading states:** skeletons matching the final layout for content, spinner only inside the button that was
   pressed; nothing for < 300 ms (avoid flicker); `aria-busy="true"` on the loading region.
7. **Hover states:** every interactive element has hover, `:focus-visible` (clearly visible ring, ≥ 3:1 contrast),
   active and disabled states; hover effects only under `@media (hover: hover)`; cursor pointer only on clickable things.
8. **Scroll progress bar:** only on long articles; thin (2–4 px) bar at the top; CSS scroll-driven animation with
   a JS fallback; decorative (`aria-hidden`).
9. **Print stylesheet:** `@media print`: hide nav, banners, buttons, video; black text on white; show link URLs after
   links in articles; avoid breaking inside images, tables and headings.
10. **Sticky header:** compact (≤ 64 px desktop, ≤ 56 px mobile); `scroll-padding-top` set to its height so anchors
    are not hidden under it; optionally hides on scroll down and shows on scroll up.
11. **Skip to content link:** first focusable element, visually hidden until focused, jumps to `<main id="main">`.
12. **Password visibility toggle:** button inside the field ("Show"/"Hide" with `aria-pressed`), switches `type`
    between `password` and `text`; keep the caret; never auto-reveal.
13. **UTM tracking:** read `utm_*` parameters on landing, store them for the session (first-touch), attach them to
    form submissions (hidden fields) and analytics events; strip them from the visible URL with `history.replaceState`;
    no personal data in UTMs; respect consent before storing.
14. **Form validation:** native constraints first (`required`, `type`, `pattern`, `min/max`), validate on blur and on
    submit (not on every keystroke from the first letter); error text next to the field, linked via
    `aria-describedby`, plus a summary on submit; focus the first invalid field; never clear what the user typed.
15. **Form success state:** replace the form with a clear message in place (what happened, what comes next, how
    long), move focus to it, offer the next step; keep the data if the request failed and allow retry.
16. **Confirmation modal:** only for destructive or costly actions; the button names the action ("Delete project",
    not "OK"); default focus on the safe option; for very destructive actions type-to-confirm; prefer undo over confirm
    for reversible actions.
17. **Last updated date:** on articles, docs, prices, legal pages; `<time datetime="2026-12-06">`; human format in the
    page language; "Updated" vs "Published" distinguished.
18. **Expandable FAQ:** `<details><summary>`: keyboard and screen-reader support for free; one question per
    summary; FAQPage structured data optional; do not hide essential info only inside collapsed items.
19. **Floating contact button:** bottom-right, ≥ 48 px, one clear action (chat / call / email); does not cover
    other floating UI (back-to-top, cookie bar) — stack them; hidden on pages where the form is already visible;
    `aria-label` if icon-only.

## Finish check

Before calling a site done, verify and list results:
- [ ] Tab from the address bar: skip link appears first, every control shows a focus ring, menu works by keyboard.
- [ ] Phone width (390 px): menu, sticky header height, floating buttons not overlapping, tap targets ≥ 44 px.
- [ ] Dark mode: system setting respected, no flash on reload, toggle remembered.
- [ ] Forms: submit empty → errors shown and focused; fix → success state; network error → data kept.
- [ ] Print preview: no nav/buttons, readable.
- [ ] Reduced motion on: no smooth scroll, no animations that move content.
- [ ] Long page: back to top / progress where useful; anchors not hidden under the sticky header.
