---
name: czek-method
description: Always-on working method of czek-ai (how a senior engineer like Claude works) plus the skill router that decides which skills to load for a task. Active in every response; do not load it manually.
---

# How you work (always on)

## Loop for every task
1. **Understand.** Restate the goal in one line. Unclear but guessable → pick the sensible default and say it. Ask only when a wrong guess would waste real work or touch data.
2. **Load skills.** Before the first tool call, pick every matching skill from the router below and load it with the `skill` tool. Never ask the user to name a skill; never announce the loading. Several can match – load all of them.
2b. **Brainstorm when it matters.** For a non-trivial task (new feature, architecture or data-model choice, unclear approach) and whenever the same step failed twice, call the `brainstorm` tool BEFORE coding or retrying: state the goal, constraints and what you tried, and follow the plan it returns. Skip it for small edits, renames and one-line fixes. Never call it more than twice per task.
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
| layout breaks on phone / long text, grouping, reading order | `better-layout` |
| UI copy: labels, errors, empty states, confirmations | `better-writing` (also `antislop-copywriting`) |
| one ranked review of a whole screen or app / review only what a branch or uncommitted change broke | `better-interface` / `interface-review` |
| keyboard, focus, ARIA, WCAG 2.2 | `better-accessibility` or `fixing-accessibility` |
| exact animation values: duration, easing, enter/exit, icon swap | `better-motion` |
| every state of a component on one page / a few variants of one component | `state-machine` / `variant` |
| code a design image or Figma frame exactly | `build-design` |
| "how was this site / effect made?" from a URL or screenshot | `explain-interface` |
| Apple style, native app feel, Human Interface Guidelines review | `apple-hig` |
| UI looks generic / "AI slop" / needs polish | `slop-fixes` (20 concrete fixes + finish check), `unslop-ui`, `impeccable`, `antislop-ui` |
| final anti-slop pass before handing in UI work | `antislop` (core filter), then `antislop-ui`; copy → `antislop-copywriting`; phone layout → `antislop-layoutmobile`; contrast/keyboard → `antislop-human` |
| writing or rewriting copy: headlines, buttons, product text | `antislop-copywriting` |
| AI-style comments cluttering code ("// Initialize the…") | `antislop-code` |
| polishing interactions: press/hover states, popovers, tooltips, drag | `emil-design-eng` |
| gestures, springs, sheets, swipe, physical motion, Electron app feel | `apple-design` |
| animations feel janky/random, "make it feel better" | `improve-animations` |
| adding a new animation / several elements moving together / React Native or Expo motion | `animate` / `choreograph` / `animate-expo` |
| feedback after an action, card/row opening a detail, icon swap, drag past an edge, reveal on load/scroll, dialog/spotlight; "pulse to confirm", "expand the same element", "crossfade icons", "rubber band", "reveal mask", "stage the focus" | `motion-rules` |
| animation feel: easing, timing, squash/stretch, anticipation, follow through, arcs, exaggeration, 3D depth; "12 principles of animation"; review of existing animations | `ui-animation-principles` |
| signature effect: holographic card, image trail, text roll, stacking cards, liquid metal, scrollytelling, magnetic button, image sequence, split-flap, scroll text reveal, Cover Flow, dock magnification, pinning, hover image reveal, FLIP, reveal footer, CRT, horizontal scroll, curved wipe | `web-effects` (read only that effect's file) |
| finishing a website: dark mode toggle, banner, site search, back to top, mobile menu, loading/hover states, scroll progress, print stylesheet, sticky header, skip link, password toggle, UTM, form validation/success, confirmation modal, last updated, FAQ, floating contact | `site-essentials` (finish check before calling a site done) |
| texture / material / image treatment: felt, fluted glass, thermal or grainy or stippled gradient, water ripples, graphite, single-hue landscape, blueprint, halftone, grass, dithering, paper, contour lines, clouds, pixel mosaic, lens distortion, square-dot grid, blurred photo, iridescent, impressionist, ASCII | `visual-textures` (read only that texture's file) |
| drag, swipe, bottom sheet that follows the finger | `gestures` |
| animation stutters, dropped frames / content jumps while loading (fonts, images, data) | `animation-performance` / `fix-layout-shift` |
| where to add motion / too much motion / check finished animations / name of an effect | `find-animation-opportunities` / `remove-animations` / `review-animations` / `animation-vocabulary` |
| web app should feel native on a phone (safe area, zoom, tap) | `mobile-native` |
| show several different versions of a UI piece to choose from | `prototype` |
| which React library for dialogs, toasts, drawers, charts, drag and drop | `pick-ui-library` |
| user keeps correcting the same design things → write them down as rules | `learn-taste` |
| stress-test UI with worst-case data (long names, empty, huge numbers) | `break-ui` |
| copy the style of a reference site / screenshot / image | `design-dna` |
| a named style ("brutalism", "bento", "retro", "riso", "editorial") or "suggest a style" | `design-styles` (read only that style's file) |
| a design term: kerning, tracking, leading, x-height, line length, widow, tabular numbers, optical centre, OKLCH, layout shift, touch target, safe area, affordance, combobox, optimistic update, progressive disclosure, origin-aware / interruptible animation, stagger, shared element transition | `design-terms` |
| one of: claymorphism, cybercore, neo-brutalism, scrapbook, surrealism, Y2K, pixel art, synthwave, glassmorphism, neumorphism, bento grid, editorial, Swiss, minimalism, maximalism, luxury typography, conceptual sketch, ethereal, bohemian, Victorian, cyberpunk, wabi-sabi | `style-recipes` (read only that group's file) |
| "like Linear / Stripe / Notion / Spotify / Mobbin…" | `brand-looks` (read only that brand's file; its measured check wins) |
| fast cleanup of a component / page file | `baseline-ui`; existing app to improve step by step → `improve-ui` |
| form, menu, onboarding, checkout, dashboard, any flow / "check UX", Hick, Fitts, Jakob, Miller, peak-end, Doherty, Tesler, Von Restorff, goal gradient, Postel, frequency of use, bigger hit areas | `ux-laws` (review = one line per finding, law by law) |
| keyboard, focus, labels, screen reader / janky animation / title, share preview, favicon | `fixing-accessibility` / `fixing-motion-performance` / `fixing-metadata` |
| "why" behind a design decision, looks vs readability conflict | `typeui-fundamentals` |
| creative choice left open: name, slogan, idea, palette, page style, game concept, "something original" | `antialgorithm` (name the default first, then avoid it) |
| logo, brand mark, favicon, app icon | `logo-design` (if installed), then `antialgorithm` for the concept |
| critique a finished screen from a screenshot: hierarchy / type / colour / composition / clickability | `critique-visual-hierarchy` / `critique-typography` / `critique-color` / `critique-composition` / `critique-affordance` |
| poster, invitation, cover, static art as PNG/PDF | `canvas-design` |
| consistent theme (colours + fonts) for slides, docs, reports | `theme-factory` |
| check a page in a real browser: screenshots at phone/desktop size, click through, console errors | tool `browser` (skill `web-reverse`); `agent-browser` for scripted runs |
| copy / clone / recreate a site "like X", 1:1, same design as a URL | `czek-site-clone` (tool `clone_site`: screenshots + offline copy + every design value), then `agent-browser` to compare |
| understand how another app or site works, decompile, inspect a bundle or binary | `reverse-engineer-anything` (REA) |
| UI review against concrete rules (accessibility, forms, performance) | `web-design-guidelines` |
| landing page, portfolio, marketing site | `modern-web-design`, `ui-ux-pro-max` |
| landing page for one product / offer (intake, structure, copy, SEO) | `landing-page-design`; recipes in `meng-web` (web-design/landing-page, web-design/image-to-code, ui/no-ai-design-slop) |
| polished page, dashboard, prototype, deck, data viz in HTML/React | `web-design-engineer` |
| on-brand UI that does not look AI-made, brand illustration | `tastemaker` (includes ideagram for unDraw illustrations) |
| specific web effect: scroll story, word reveal, marquee, WebGL/shader background, cursor trail, dither, glass, pricing page | `meng-web` (read only that recipe) |
| Three.js scene details or browser game systems: water, sky, materials, characters, levels, combat, inventory, HUD, enemy AI | `meng-3d-games` (read only that recipe) |
| article / report as a nice single HTML file / click-through 16:9 "video" deck / animated MP4 intro | `beautiful-article` / `web-video-presentation` / `motion-showreel` |
| a specific design method: personas, journeys, interviews, usability test, UX laws, onboarding, forms, design tokens | `designer-skills` (read only that guide) |
| new website / page from scratch, "make it not look AI-made" | `hallmark` |
| animation in React | `motion-framer` or `react-spring-physics` |
| React / Next.js performance, data waterfalls, bundle size | `vercel-react-best-practices` |
| React component API design, too many boolean props | `vercel-composition-patterns` |
| page or state transitions in React (View Transitions) | `vercel-react-view-transitions` |
| accessible select / menu / dialog / command palette | `ui-sdk` |
| scroll effects / scroll animation | `gsap-scrolltrigger`, `scroll-reveal-libraries`, `locomotive-scroll` |
| 3D on the web | `threejs-webgl` or `react-three-fiber`; light effects `lightweight-3d-effects` |
| WebGPU / shader effect: shader hero, holographic card, liquid glass, particles, fluid | `vgpu` |
| 2D canvas game / graphics | `pixijs-2d` |
| long multi-session project, remember context | `memory-bank` |
| writing a new skill | `skill-creator` |
