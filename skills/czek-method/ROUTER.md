# Which skill for which task (full table)

| Task looks like… | Load |
|---|---|
| bug, error, crash, "doesn't work", failing test | `czek-debugging`, `systematic-debugging` |
| app/window blank, black, won't start, does nothing | `app-debugging`, `czek-debugging` |
| writing or fixing tests, "add tests", TDD | `czek-testing`, `test-driven-development` |
| any non-trivial change before you finish | `czek-review`, `verification-before-completion` |
| cleanup, restructure, rename, split a big file | `czek-refactor` |
| slow, optimize, faster, memory, performance | `czek-performance` |
| login, passwords, keys, SQL, auth, uploads, user input | `czek-security` |
| security audit, pen test, vulnerability review | `security-audit`, `czek-security` |
| commit, branch, merge, PR, git trouble | `czek-git` |
| new project, scaffold, "make an app/website/game" | `czek-new-project` |
| unknown library/API/framework, version questions | `czek-research` |
| any UI: web page, app screen, component, CSS, layout | `czek-frontend`, `impeccable`, `ui-ux-pro-max`, `frontend-design` |
| UI generic / "AI slop" / needs polish; new page from scratch, "not AI-made" | `hallmark`, `slop-fixes`, `unslop-ui`, `antislop-ui` |
| final anti-slop pass before handing in UI | `antislop`, then `antislop-ui`; copy → `antislop-copywriting`; phone layout → `antislop-layoutmobile`; contrast/keyboard → `antislop-human` |
| AI-style comments cluttering code ("// Initialize the…") | `antislop-code` |
| finishing a website: dark toggle, banner, search, 404, validation, modal, FAQ, sticky CTA, mobile nav | `site-essentials` (finish check before calling a site done) |
| landing page, portfolio, marketing site | `modern-web-design`, `ui-ux-pro-max` |
| landing page for one product / offer (intake, structure, copy, SEO) | `landing-page-design`; recipes in `meng-web` |
| polished page, dashboard, prototype, deck, data viz | `web-design-engineer` |
| on-brand UI that does not look AI-made, brand illustration | `tastemaker` (includes ideagram for unDraw) |
| company/shop/café/studio site, "looks generic" | `design-taste-frontend` (if installed) |
| design, mockup, wireframe, prototype, design system, canvas/"na plátně"/FigCraft | `czek-design` (FigCraft via the design tool) |
| fonts: choosing a font, font pairing, "better font" | `czek-fonts` |
| text sizes, line height, palette, dark mode, contrast, radius, shadows, icons | `better-typography`, `better-colors`, `better-ui` |
| layout breaks on phone, long text, grouping, reading order | `better-layout` |
| UI copy: labels, errors, empty states, headlines, buttons | `better-writing`, `antislop-copywriting` |
| ranked review of a whole screen / review of a branch diff | `better-interface`, `interface-review` |
| UI review against concrete rules (accessibility, forms, performance) | `web-design-guidelines` |
| critique a finished screen: hierarchy / type / colour / composition / clickability | `critique-visual-hierarchy`, `critique-typography`, `critique-color`, `critique-composition`, `critique-affordance` |
| keyboard, focus, labels, screen reader, ARIA, WCAG | `better-accessibility`, `fixing-accessibility` |
| title, share preview, favicon, metadata | `fixing-metadata` |
| stress-test UI with worst-case data (long names, empty, huge numbers) | `break-ui` |
| several versions of a UI piece to choose from | `prototype` |
| every state of a component / a few variants | `state-machine`, `variant` |
| code a design image or Figma frame exactly | `build-design` |
| "how was this site / effect made?" from a URL or screenshot | `explain-interface` |
| reference style: copy a site's style / a named style / a style group | `design-dna`, `design-styles`, `style-recipes` (read only that file) |
| "like Linear / Stripe / Notion / Spotify / Mobbin…" | `brand-looks` (read only that brand's file; its measured check wins) |
| a design term: kerning, OKLCH, touch target, affordance, stagger… | `design-terms` |
| any flow / "check UX" / Hick, Fitts, Jakob, Miller, peak-end… | `ux-laws` (review = one line per finding, law by law) |
| "why" behind a design decision, looks vs readability | `typeui-fundamentals` |
| fast cleanup of a component/page file | `baseline-ui`; existing app step by step → `improve-ui` |
| logo, brand mark, favicon, app icon | `logo-design` (if installed), then `antialgorithm` |
| creative choice left open: name, slogan, palette, concept, "something original" | `antialgorithm` (name the default first, then avoid it) |
| poster, invitation, cover, static art as PNG/PDF | `canvas-design` |
| consistent theme (colours + fonts) for slides, docs, reports | `theme-factory` |
| Apple style / native app feel / HIG review / gestures, springs, sheets, Electron feel | `apple-hig`, `apple-design`, `gestures` |
| user keeps correcting the same design things → write them down as rules | `learn-taste` |
| which React library: dialogs, toasts, drawers, charts, drag and drop | `pick-ui-library` |
| accessible select / menu / dialog / command palette | `ui-sdk` |
| check a page in a real browser: screenshots, click through, console errors | tool `browser` (skill `web-reverse`); `agent-browser` for scripted runs |
| clone / recreate a site 1:1, same design as a URL | `czek-site-clone` (tool `clone_site`), then `agent-browser` to compare |
| decompile, inspect a bundle or binary | `reverse-engineer-anything` (REA) |
| exact animation values: duration, easing, enter/exit, icon swap | `better-motion` |
| polishing interactions: press/hover states, popovers, tooltips, drag | `emil-design-eng` |
| animations feel janky/random, "make it feel better" | `improve-animations` |
| new animation / several elements together / React Native or Expo motion | `animate`, `choreograph`, `animate-expo` |
| animation in React | `motion-framer`, `react-spring-physics` |
| feedback after an action, card opens a detail, reveal on scroll, dialog/spotlight | `motion-rules` |
| animation feel: easing, squash, anticipation, arcs, 12 principles | `ui-animation-principles` |
| signature effect: holographic card, image trail, liquid metal, scrollytelling, CRT… | `web-effects` (read only that effect's file) |
| animation stutters, dropped frames, content jumps while loading | `animation-performance`, `fix-layout-shift`, `fixing-motion-performance` |
| where to add motion / too much motion / name an effect | `find-animation-opportunities`, `remove-animations`, `review-animations`, `animation-vocabulary` |
| scroll effects / scroll animation | `gsap-scrolltrigger`, `scroll-reveal-libraries`, `locomotive-scroll` |
| web app should feel native on a phone (safe area, zoom, tap) | `mobile-native` |
| texture / material / image treatment: felt, glass, gradient, water, halftone… | `visual-textures` (read only that texture's file) |
| specific web effect: scroll story, WebGL background, cursor trail, glass, pricing page | `meng-web` (read only that recipe) |
| Three.js scene details or browser game systems | `meng-3d-games` (read only that recipe) |
| 3D / shaders on the web: three.js scenes, WebGPU effects, canvas games | `threejs-webgl`, `react-three-fiber`, `vgpu`, `pixijs-2d`; light effects `lightweight-3d-effects` |
| React work: waterfalls/bundle size, boolean-prop API design, View Transitions | `vercel-react-best-practices`, `vercel-composition-patterns`, `vercel-react-view-transitions` |
| article/report as one HTML / 16:9 deck / animated MP4 intro | `beautiful-article`, `web-video-presentation`, `motion-showreel` |
| a design method: personas, journeys, usability test, design tokens | `designer-skills` (read only that guide) |
| user wants to talk an idea through before anything is built | `brainstorming` (asks the user; different from tool `brainstorm`) |
| written plan first, follow a plan, hand its tasks to subagents | `writing-plans`, `executing-plans`, `subagent-driven-development` |
| everything must be finished and proven; it came back half done | `unlazy` |
| script a click-test of a web app / build an MCP server / release notes | `webapp-testing` / `mcp-builder` / `changelog-generator` |
| long multi-session project, remember context | `memory-bank` |
| writing a new skill | `skill-creator` |
