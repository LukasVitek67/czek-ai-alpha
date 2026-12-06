---
name: ux-laws
description: Apply and audit 10 psychology-based UX laws (Hick, Fitts, Jakob, Miller, Peak-End, Doherty, Tesler, Aesthetic-Usability, Von Restorff, Goal Gradient) with concrete numbers for code. Use when designing or reviewing any screen, form, menu, onboarding, checkout, dashboard or flow, or when the user names one of these laws.
---

# UX laws

Ten rules about how people perceive and use interfaces. Each one below has: the idea in one line, what to do in
code with concrete numbers, what to check, and the typical violation. They are heuristics, not physics: when a law
conflicts with the user's explicit request, a platform convention or accessibility, the other side wins and you say so.

## How to use

- **Building:** before writing UI, go through the "Do" lines of the laws that touch this screen (usually 4–6 of them).
- **Reviewing** ("check this against UX laws", "audit UX"): go law by law, output one line per finding:
  `law → file:line or element → problem → fix`. Skip laws that do not apply; do not invent findings to fill all 10.
  End with the 3 fixes that matter most.
- Prefer measuring (count items, measure target size in px, time a response) over opinion. Say what you measured.

## 1. Hick's law: more choices = slower decision

Decision time grows with the number and complexity of options.

- **Do:** one primary action per screen or section. Navigation: ≤ 7 top-level items; more → group or "More".
  Long lists (> 10–15 options) get search, filters or grouping. Show common options first, the rest behind
  "Show all" or progressive disclosure. Good defaults remove a choice entirely.
- **Check:** count the visible clickable choices in the main area. Count equal-weight buttons in a row.
- **Violation:** 3+ buttons of the same style side by side; a settings page with 40 toggles on one screen;
  a pricing table with 5 plans and no highlighted one.
- **Don't overdo:** hiding things people need every day behind menus is worse than showing them.

## 2. Fitts's law: small and far = slow and error-prone

Time to hit a target depends on its distance and size.

- **Do:** touch targets ≥ 44×44 px (Apple) / 48×48 dp (Material), on desktop ≥ 32 px high for controls; ≥ 8 px gap
  between adjacent targets. Make the whole row/card clickable, not just the text or an icon. Put the primary action
  where the hand or cursor already is (end of the form, bottom area on mobile within thumb reach). Screen edges and
  corners are "infinitely large" for a mouse: use them for menus and toolbars. Labels of checkboxes/radios are clickable.
- **Check:** measure the hit area (padding counts, visual size does not have to). Look for icon-only buttons < 32 px.
- **Violation:** a 16 px "×" close button; links in body text as the main mobile action; destructive and confirm
  buttons touching each other.
- **Inverse use:** make dangerous actions (delete account) deliberately smaller and further away, and confirm them.

## 3. Jakob's law: people expect your site to work like the others

Users spend most of their time on other products and bring those habits.

- **Do:** logo top-left links home; search top or top-right with a magnifier; cart/account top-right; links look like
  links; dialog button order follows the platform (Windows, macOS, Android, iOS differ); swipe/back,
  Esc closes dialogs, Enter submits, Ctrl/Cmd+K for command palettes. Use native controls (`<select>`, `<input
  type="date">`, `<dialog>`) unless you have a reason. Standard icons for standard meanings (trash = delete, gear = settings).
- **Check:** list every place the UI does something differently from common products in the same category. Each one
  needs a reason worth the relearning cost.
- **Violation:** hamburger menu on a wide desktop with space for 5 links; custom scrollbars that hide where you are;
  a heart icon that means "save to list".
- **Note:** distinct *look* is fine (and wanted). Unfamiliar *behaviour* is what costs users.

## 4. Miller's law: working memory holds a few chunks

People can keep roughly 4–7 items in mind at once; chunking helps more than the exact number.

- **Do:** chunk long strings (phone `123 456 789`, IBAN in groups of 4, codes `ABCD-EFGH`). Split long forms into
  logical groups or steps with headings. Never make the user remember something from a previous screen: show it
  again (order summary, chosen plan, the code they must type). Dashboards: group metrics into ≤ 5–7 blocks.
- **Check:** does any step require remembering a value from somewhere else? Any group > 7 unlabeled items?
- **Violation:** a 16-digit number shown unbroken; a 25-field form with no sections; "enter the code from the
  previous page".
- **Don't misuse:** this is not a rule that menus must have ≤ 7 items (that is Hick + scanning). It is about memory.

## 5. Peak-end rule: people judge an experience by its peak and its end

Memory of an experience is shaped by the most intense moment and the last one, not the average.

- **Do:** find the emotional peak (first success, the "it works" moment) and make it clearly felt: immediate visible
  result, short celebratory state, never a blank screen. Design the end deliberately: success screen after checkout,
  sign-up or submit that says what happened, what comes next, and offers the next sensible step. Make errors at the
  end (payment failed, upload failed) recoverable without losing input.
- **Check:** what does the user see right after the last action of each flow? Is there a dead end or a generic toast?
- **Violation:** a form that clears itself and shows a 2 s grey toast "Saved"; a failed payment that empties the cart.

## 6. Doherty threshold: respond within ~400 ms

Productivity and engagement drop when the system answers slower than roughly 400 ms.

- **Do:** every click/tap gives visual feedback in < 100 ms (pressed state, spinner on the button). If work takes
  longer: optimistic UI (show the result, roll back on error), skeletons that match the final layout, progress
  with numbers for > 2–3 s, background work for > 10 s. Debounce search 150–300 ms, not more. Animations for UI
  state 150–300 ms; longer only for big spatial changes.
- **Check:** measure (DevTools Performance or `performance.now()` around the handler). Report the number.
- **Violation:** a button that does nothing visible for 1.5 s and then navigates; a full-page spinner for a list
  that could render a skeleton; a 600 ms fade on every dropdown.

## 7. Tesler's law: complexity can only be moved, not removed

Every system has inherent complexity; the question is whether the user or the software carries it.

- **Do:** let the software carry it. Detect instead of asking (country from locale, card type from the number, city
  from postal code). Accept many input formats and normalise (phone with or without spaces, dates in several forms).
  Sensible defaults with an "Advanced" section for the rest. Prefill what you already know.
- **Check:** list every field and decision the user must make. For each: can the system decide or infer it?
- **Violation:** "Enter phone in format +420XXXXXXXXX"; asking for card type; a required field that the app already knows.
- **Limit:** do not hide complexity so far that experts cannot reach or override it.

## 8. Aesthetic-usability effect: good-looking feels easier

People perceive attractive design as more usable and forgive small problems in it.

- **Do:** consistent spacing scale, aligned grid, deliberate type hierarchy, restrained colour, polished details
  (states for hover/focus/disabled/empty/loading). Use the project's design skills for the look itself.
- **Check:** in usability review or testing, do not let a beautiful screen hide real problems: test tasks, do not
  ask "do you like it".
- **Violation:** inconsistent radii and spacings, misaligned edges, default browser focus removed with no replacement.
- **Warning:** the effect masks usability issues. Pretty is never an excuse to skip the other 9 laws or contrast
  (text ≥ 4.5:1, large text and UI parts ≥ 3:1).

## 9. Von Restorff effect (isolation): the different one is remembered

Among similar items, the one that stands out is noticed and remembered.

- **Do:** exactly one thing per view gets the strongest contrast: the primary action, the recommended plan, the
  critical alert. Make it differ in more than colour (size, weight, position, icon, label) so colour-blind users
  see it too. Keep everything else calm.
- **Check:** squint test / blurred screenshot: what stands out first? Is it the thing that should?
- **Violation:** every button a bright colour; three "Recommended" badges; red used both for errors and for decoration;
  a highlighted item that is not the important one.
- **Don't overuse:** motion and flashing to grab attention are distracting and can be an accessibility problem
  (respect `prefers-reduced-motion`).

## 10. Goal-gradient effect: closer to the goal = more effort

People speed up as they approach a goal, and a visible head start increases completion.

- **Do:** show progress in multi-step flows (step 2 of 4, progress bar, checklist). Give a head start: count steps
  already done (account created = step 1 completed), loyalty "2 of 10 stamps" already filled. Keep the number of
  steps honest and short; make the last steps the shortest. Onboarding checklists with ticks.
- **Check:** does every flow with > 2 steps show where the user is and how much is left? Does the bar ever go backwards?
- **Violation:** a wizard with no indication of length; a progress bar stuck at 90 %; "almost done" followed by 5 more screens.

## Conflicts between laws (decide, then say which won)

- Hick (fewer visible options) vs Fitts (frequent actions big and close): frequent actions stay visible, rare ones move.
- Von Restorff vs Aesthetic: one strong accent, not a loud page.
- Tesler vs Jakob: inferring input is good until it behaves unexpectedly; always let the user see and correct the inferred value.
- Doherty vs honest feedback: optimistic UI must roll back visibly on failure, never fail silently.
