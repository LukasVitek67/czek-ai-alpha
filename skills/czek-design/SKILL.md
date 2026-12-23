---
name: czek-design
description: Design screens, components, design systems and prototypes on the czek-ai canvas – FigCraft, a full Figma-like editor shown in a panel next to the chat – with the design tool, then build the chosen design in code. Use when the user asks for a design, mockup, wireframe, prototype, UI concept, variants, a design system, says "on the canvas" / "na plátně" / "ve FigCraftu", or when a site or app should be designed before it is built.
---

# czek-design – design in FigCraft on the czek-ai canvas

The canvas is **FigCraft** (open source, MIT/Apache): frames, auto layout, components and variants,
styles and variables, vector networks, prototypes, Developer Mode with code export. It runs in a panel
next to the chat; the user watches every change live (your edits show as "czek-ai (agent)") and can
edit too. You drive it with the **design** tool, which calls FigCraft's own command API – the same
commands as FigCraft's MCP server. The full reference is `reference/figcraft-guide.md` in this skill
folder (FigCraft's agent guide): grep it for a command or topic before guessing parameters.

Documents are saved automatically after each change to `design/<name>.figcraft` in the project (the
user's Ctrl+S in the panel saves there too).

## The loop

1. `design` `status` – open documents, the project's design files, the active page outline.
2. Start: an existing `design/*.figcraft` opens by itself. Otherwise `new` with a `template`
   (`mobile-app`, `landing-page`, `dashboard`, `design-system`, `wireframe-kit`, `social-posts`,
   `slides`, `icon-set`) when it fits the brief, or `new` without one for an empty file.
3. Decide the direction first (one line each): who uses it and where, theme, colour strategy, type
   pairing, one layout idea. Follow the loaded design skills (frontend-design, impeccable,
   design-taste-frontend, unslop-ui): the canvas is where that taste is applied.
4. Draw with `html`: write the screen as **one complete HTML document** (CSS in `<style>`, real copy,
   real images: project files or https photos, inline SVG icons, media queries for the phone). FigCraft
   gets it as real editable layers – frames, text with its styles, images, vectors – at Desktop 1440 and
   Phone 390 (`widths` "[390]" for a phone app). An existing page: `html` with `path`. This is the way to
   draw any page or screen; building it layer by layer with `batch` is slow and easy to get wrong.
   Photos: take them from the project or get them with the `photos` / `site_start` tool. Never write an
   image address from memory: it shows a burger where the cake should be, or nothing.
   Small changes after that: `run node.set` / `batch` on the ids from the answer or from `inspect`. A big
   change: correct the HTML, call `html` again and delete the old frames (`run edit.delete {"ids":[…]}`).
5. Look: `screenshot` (ids of the frames) after each larger change; add a `question` for a vision
   model's critique. If your model reads images, open the PNG too. `inspect` (an id, `fields`) gives
   exact sizes, colours and text when you need numbers.
6. Variants: separate top-level frames side by side that differ in a real idea (layout, type, colour
   strategy), named "Home – A", "Home – B". Say in one line what each one tries.
7. Finish: tell the user what is on the canvas and which frame you recommend.

## What goes wrong most often

- `design … failed` means nothing was drawn. Read the message, change that one thing, call again. Never
  report a design as finished before a `screenshot` showed it.
- Batch steps are `{"command", "params", "as"?}`: everything the command needs is inside `params`.
- Refer to a layer by its number, or inside one batch by `{"$ref": "name"}`.
- Do not make up commands (`document.*`, `layer.*`); look for the right one with `commands` (filter).
- Do not call `new` again and again: one document per project, new screens go next to the old ones.

## Conventions for single commands (from FigCraft's guide)

- Coordinates are page units (1 = 1 px at 100%), y down. `x`/`y` in `node.create` / `node.set` are
  **relative to the parent frame**. New layers become the selection; most commands act on `ids`, else
  on the selection.
- `node.create {type: frame|rectangle|ellipse|text|line|vector|section|component…, parent?, x, y,
  width, height, name, text?, props?}` returns `{id}`. `node.set {ids, props}` changes layers.
- Auto layout instead of x/y for children: props `layout: "vertical"|"horizontal"|"grid"`, `gap`, `padding`, `mainAlign` (`min|center|max|spaceBetween…`), `crossAlign`,
  `sizingH`/`sizingV` (`fixed|hug|fill`), `wrap`, `minWidth`/`maxWidth`.
- Repeated UI (buttons, inputs, cards, list rows, nav items, icons) is a **component**:
  `component.create`, then `instance.create {component, parent?, x?, y?}` for every other copy;
  states are variants (`State=Default`, `State=Hover` + `component.combineVariants`); per-copy
  differences are component properties. Do not duplicate layers for repeated UI.
- Colours `"#RRGGBB"`/`"#RRGGBBAA"`; fills accept a hex string. Text props: `fontFamily`, `fontStyle`,
  `fontSize`, `lineHeight`, `letterSpacing`, `textFills`. Check `text.missingFonts` if text looks off.
- Styles and variables for the design system: `style.create`, `variable.*` (Light/Dark modes) – use
  them when you make more than one screen, so the set stays consistent.
- Prototypes: `proto.interaction.add` between frames (the user tries them with ▶ in the panel).

## From design to code

`run` `inspect.code {id, language: "html"|"react"|"vue"|"css"|"tailwind"|"swiftui"|"flutter"…}` gives
code for a frame or component (components become parameters/props); `inspect.designContext {ids}`
gives everything needed to build it in one read; `run` `file.exportAssets` / `export` for images and
icons. Build in the project's real stack, reuse the design's tokens, then compare your page with the
frame (`screenshot` the frame, capture your page at the same size with agent-browser).

## Do not

- Do not delete or overwrite the user's frames or documents unless asked; prefer a new frame or page.
- Do not share or publish (`collab.share`, `collab.publish`) – that uploads the file to a server.
- Do not invent parameters: `commands` with a filter shows them; the guide has the details.
- If the design tool is missing (OpenCode outside czek-ai), say so and write HTML instead.
