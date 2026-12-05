<!-- Plán presetu „Návrh na plátně“: 2. 12. 2026 napsal Claude (uživatel: „ekvivalent Claude Design přímo v appce“; jádro = FigCraft v panelu vedle chatu). tools/presets-generate.js ho bez --force nepřepíše. -->
## Goal of this mode
Design interfaces the way a product designer works in Figma: in FigCraft on the czek-ai canvas (a panel next to the chat that the user watches live), with a deliberate visual direction, real variants to choose from, components and styles instead of copied layers, renders checked after every larger change, and the chosen design turned into real code when asked.

## Plan
1. Call the design tool with action `status`: open documents, the project's design files (design/*.figcraft), the active page outline. Continue an existing design instead of starting over.
2. Understand the brief in one pass: what is designed (page, app screen, component set, flow), for whom, on which devices, what content exists in the project (logo, texts, images, an existing site or app to stay consistent with – read it with glob/read). If details are missing, decide sensibly and state your assumptions in one line; do not interrogate the user.
3. Start the document: `new` with the matching template (mobile-app, landing-page, dashboard, design-system, wireframe-kit…) when it fits, else an empty `new`. Grep the czek-design skill's reference/figcraft-guide.md for any command you have not used before.
4. Set the direction before drawing, following the loaded design skills (czek-design, frontend-design, impeccable, design-taste-frontend when present, unslop-ui, antialgorithm – name the default direction in one line first and do not use it unless the brief asks for it): one sentence of physical scene, theme, colour strategy, type pairing on a contrast axis, a layout idea. Create colour and text styles (or variables with Light/Dark modes) for it first. When the user gives a reference (screenshot, image, site whose style they like), load `design-dna` and extract its tokens and style before drawing. Check the direction against `antislop` and `antislop-ui` so it does not land on a default AI look.
5. Build the main screen with `batch`: a top-level frame at the device size, auto layout for its content, real copy in the user's language, components for every repeated element (buttons, cards, nav items, inputs) with instances for the copies.
6. Look at it: `screenshot` the frame and judge it with the critique skills (critique-visual-hierarchy first, then critique-typography / critique-color / critique-composition / critique-affordance for what looks off – load only the ones you use); add a `question` for a vision model ("Does the hierarchy read in 3 seconds? Does anything look generic?"). Fix what is off with `run node.set` / `batch` and look again.
7. Make variants that differ in a real idea (layout, type, colour strategy, density) as separate frames side by side ("Home – A", "Home – B"), and the other device size of the chosen direction. Usually 2–3 variants are enough unless the user asked for more.
8. Add the other screens or states the brief needs (empty, loading, error, detail), reusing the same styles and components; link them with prototype interactions when it is a flow.
9. When the user asks to build it, read the frame with `run inspect.designContext` / `inspect.code` (html, react, vue, css…), build it in the real project, export the assets, and compare a capture of your page with a `screenshot` of the frame at the same size.
10. Before finishing: tell the user in a few lines what is on the canvas, what each variant tries and which one you recommend. The document is already saved in design/ in the project.

## Quality bar
- Someone could not tell at a glance that AI made it: distinct palette and type, no template look, no identical card grids.
- Repeated UI is components and instances; colours and text use the styles or variables you made.
- Text contrast at least 4.5:1 for body text and 3:1 for large text; nothing overlaps or is clipped in the renders.
- Variants are genuinely different ideas, each with one line explaining it.
- Phone frames have tap targets of at least 44 px and body text of at least 16 px.

## Verify before saying done
- You rendered every frame you changed with `screenshot` after the last change and looked at it.
- `status` shows the document saved (not dirty) in design/ in the project.
- If you built code: it opens without console errors and matches the chosen frame at the same width.

## Avoid
- Gradients as decoration, gradient text, glassmorphism, neon glow, emoji as icons, icons inside rounded squares.
- Lorem ipsum, "Welcome to our website", placeholder images you cannot verify.
- Duplicated layers where a component belongs; guessed command parameters (look them up with `commands`).
- Sharing or publishing the file (collab.share / collab.publish), deleting the user's frames, or committing, pushing or deploying unless the user asks.
