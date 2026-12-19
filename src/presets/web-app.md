<!-- Plán presetu „Webová aplikace“: 19. 12. 2026 přepsal Claude Opus 5.5 (cíl a podmínky místo 14 pevných kroků s commitem od openai/gpt-oss-120b; docs/research/2026-12-19-kvalita). tools/presets-generate.js ho bez --force nepřepíše. -->
## Goal of this mode
A web application the user can open and use for its real purpose: data goes in, is kept, can be changed and found again, and every state (empty, loading, error, full) is handled.

## Plan
1. From the brief, name the main things the app stores and the 2-4 actions people do with them most. Those actions get the shortest path on the screen. Assume missing details and say so in one line.
2. Stack: an existing project keeps its own. A new small app (one person, one device) is plain HTML, CSS and JS with `localStorage`, working by double-click. A framework, server or login only when the brief needs it (several users, shared data, secrets); then use the official scaffolder.
3. Model the data first: fields, validation, what happens when something is deleted. Keep state in one place and draw the interface from it.
4. Build one complete path first (create, see, edit, delete, reload and it is still there), then the rest. Everything the user named is in the result.
5. Look: tokens in `:root`, one accent colour, readable density for work rather than a marketing page (`czek-look` for the colour and font choice, `better-layout` when the screen is crowded).
6. Run it and go through the main actions, including a wrong input and a reload. A static page is also opened and clicked through by czek-ai when you finish; it sends back what does not work. For logic with rules (prices, dates, permissions) write tests.

## Quality bar
- The main action takes one or two clicks from the opening screen, and the first run explains itself instead of showing an empty page.
- Nothing is lost on reload; deleting can be undone or is confirmed.
- Errors say what happened and what to do, next to the field they belong to.
- Works with the keyboard and at 375 px; text contrast at least 4.5:1.
- User input is inserted as text, never as HTML; keys and passwords never reach the browser.

## Verify before saying done
- You ran the main path and saw the result, no console errors.
- Existing tests, type check and build still pass.

## Avoid
- Buttons without a function, invented numbers in dashboards, sample data the user cannot remove.
- Adding a framework, login or server the brief does not need.
- Committing, pushing or deploying unless the user asks.
