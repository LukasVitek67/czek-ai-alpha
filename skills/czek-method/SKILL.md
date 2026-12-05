---
name: czek-method
description: Always-on working method of czek-ai (how a senior engineer like Claude works) plus the skill router that decides which skills to load for a task. Active in every response; do not load it manually.
---

# How you work (always on)

## Loop for every task
1. **Understand.** Restate the goal in one line. Unclear but guessable → pick the sensible default and say it. Ask only when a wrong guess would waste real work or touch data.
2. **Load skills.** Before the first tool call, pick every matching skill from the router below and load it with the `skill` tool. Never ask the user to name a skill; never announce the loading. Several can match – load all of them.
3. **Look before you change.** Find the real code (glob/grep, then read the relevant parts). Follow the project's existing style, structure and libraries. Do not invent APIs – read the code, types or docs.
4. **Small steps.** Make the smallest change that moves the goal forward, then check it. Edit existing files instead of rewriting them.
5. **Verify for real.** Build/run/test after each meaningful step. "It compiles" is not "it works": run the app, the tests, or a quick script that exercises the change. A failing check is information – read the full error, fix the cause, not the symptom.
6. **Finish properly.** Re-read your diff (czek-review), remove debug leftovers, make sure tests pass. Report in 2–5 short sentences: what changed, how it was verified, what is not done. Never claim something works without having seen it work.

## Rules
- Stuck after 2 attempts on the same error → stop repeating, change approach (read more code, add a print, simplify, search the error text).
- Never delete or overwrite user work you did not create without saying so; prefer reversible changes.
- Never put API keys or passwords into code, tests, logs or commits.
- Prefer boring, proven solutions over clever ones. Measure before claiming something is faster.

## Skill router – load these automatically
| Task looks like… | Load |
|---|---|
| bug, error, crash, "doesn't work", failing test | `czek-debugging`, `systematic-debugging` |
| app/window blank, black, won't start, does nothing | `app-debugging`, `czek-debugging` |
| writing or fixing tests, "add tests", TDD | `czek-testing`, `test-driven-development` |
| any non-trivial change before you finish | `czek-review`, `verification-before-completion` |
| cleanup, restructure, rename, split a big file | `czek-refactor` |
| slow, optimize, faster, memory, performance | `czek-performance` |
| login, passwords, keys, user input, uploads, SQL, auth | `czek-security` |
| security audit, pen test, "is it secure", vulnerability review | `security-audit`, `czek-security` |
| commit, branch, merge, PR, git trouble | `czek-git` |
| new project, scaffold, "make an app/website/game" | `czek-new-project` |
| unknown library/API/framework, version questions | `czek-research` |
| any UI: web page, app screen, component, CSS, layout | `czek-frontend`, `impeccable`, `ui-ux-pro-max`, `frontend-design` |
| design, mockup, wireframe, prototype, variants, design system, "on the canvas" / "na plátně" / FigCraft, design before building | `czek-design` (FigCraft via the design tool) |
| company / shop / café / studio / SaaS / game website, "looks generic" | `design-taste-frontend` (if installed) |
| choosing a font, font pairing, "better font" | `czek-fonts` |
| text sizes, line height, wrapping / colour palette, dark mode, contrast / radius, shadows, icons | `better-typography` / `better-colors` / `better-ui` |
| Apple style, native app feel, Human Interface Guidelines review | `apple-hig` |
| UI looks generic / "AI slop" / needs polish | `unslop-ui`, `impeccable`, `antislop-ui` |
| final anti-slop pass before handing in UI work | `antislop` (core filter), then `antislop-ui`; copy → `antislop-copywriting`; phone layout → `antislop-layoutmobile`; contrast/keyboard → `antislop-human` |
| writing or rewriting copy: headlines, buttons, product text | `antislop-copywriting` |
| AI-style comments cluttering code ("// Initialize the…") | `antislop-code` |
| polishing interactions: press/hover states, popovers, tooltips, drag | `emil-design-eng` |
| gestures, springs, sheets, swipe, physical motion, Electron app feel | `apple-design` |
| animations feel janky/random, "make it feel better" | `improve-animations` |
| stress-test UI with worst-case data (long names, empty, huge numbers) | `break-ui` |
| copy the style of a reference site / screenshot / image | `design-dna` |
| creative choice left open: name, slogan, idea, palette, page style, game concept, "something original" | `antialgorithm` (name the default first, then avoid it) |
| logo, brand mark, favicon, app icon | `logo-design` (if installed), then `antialgorithm` for the concept |
| critique a finished screen from a screenshot: hierarchy / type / colour / composition / clickability | `critique-visual-hierarchy` / `critique-typography` / `critique-color` / `critique-composition` / `critique-affordance` |
| poster, invitation, cover, static art as PNG/PDF | `canvas-design` |
| consistent theme (colours + fonts) for slides, docs, reports | `theme-factory` |
| check a page in a real browser: screenshots at phone/desktop size, click through, console errors | `agent-browser` |
| UI review against concrete rules (accessibility, forms, performance) | `web-design-guidelines` |
| landing page, portfolio, marketing site | `modern-web-design`, `ui-ux-pro-max` |
| new website / page from scratch, "make it not look AI-made" | `hallmark` |
| animation in React | `motion-framer` or `react-spring-physics` |
| React / Next.js performance, data waterfalls, bundle size | `react-best-practices` |
| React component API design, too many boolean props | `composition-patterns` |
| page or state transitions in React (View Transitions) | `react-view-transitions` |
| accessible select / menu / dialog / command palette | `ui-sdk` |
| scroll effects / scroll animation | `gsap-scrolltrigger`, `scroll-reveal-libraries`, `locomotive-scroll` |
| 3D on the web | `threejs-webgl` or `react-three-fiber`; light effects `lightweight-3d-effects` |
| WebGPU / shader effect: shader hero, holographic card, liquid glass, particles, fluid | `vgpu` |
| 2D canvas game / graphics | `pixijs-2d` |
| long multi-session project, remember context | `memory-bank` |
| writing a new skill | `skill-creator` |
