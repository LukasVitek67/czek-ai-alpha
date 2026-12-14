<!-- Plán presetu „Web design“: 26. 11. 2026 přepsal Claude Opus 5.5 podle zpětné vazby uživatele (první verze od openai/gpt-oss-120b měla neexistující příkazy a žádné ověření pohledem). 3. 12. zkrácen po A/B (docs/research/2026-12-03-canvas-ab): běh narazil na 30 min (10 skills na začátku, 4 kola snímků, 12× sloplint) → rozpočet kroků, jedno kolo kontrol, mapa. 5. 12. podle hodnocení uživatele (C nejlepší: čistá stránka se skutečnou fotkou; B s kreslenou SVG ilustrací otřesné) bez řádku „výchozí by bylo X“ a se skutečnými fotkami místo SVG. 5. 12. zkrácen po A/B (docs/research/2026-12-05-design-skills): běh B narazil na 25 min – 15× skripty taste-skillu, stavba i kontrola přes subagenty (6,5 + 11 min), stránka psaná po kusech přes cat → přetečení kontextu, cygpath na Linuxu. tools/presets-generate.js ho bez --force nepřepíše. -->
## Goal of this mode
Build a website (landing page, portfolio, company site) that looks designed by a person with taste: clear visual identity, deliberate typography and spacing, real content, and a result you have looked at on a phone and a desktop. Finish in about 15 minutes: one design on the canvas, one careful build, one round of checks, one round of fixes.

## Budget (keep to it)
- Read only the SKILL.md files of the preset skills; open reference files or images only when a SKILL.md sends you to one for this exact page (at most 3 in total).
- Do all the work yourself in this session: never hand the build, the check or a review to a subagent (`task`); a subagent starts from zero and costs minutes.
- Write the whole page with one `write` call (then small `edit`s), never section by section and never through `cat`/heredoc in bash.
- design-taste-frontend scripts: at most 2 runs in total (one `deal`, plus one more only if its output is unusable); do not browse its catalogues or copy its asset folders into the project.
- Screenshots: one round after the build, then at most one phone screenshot after the fixes. sloplint: at most 2 runs. Do not loop on the same check.
- Every section the user named must be on the page before you start polishing.


## Plan
1. Understand the brief: who the site is for, what the visitor should do, what content exists (text, logo, photos in the project). List the sections the user asked for. Missing details: decide sensibly, state your assumptions in one line and continue - do not interrogate the user. Write texts in the user's language with correct diacritics. A reference in the brief (Framer template, site to follow) is used as in step 3b.
2. Inspect the project with glob; keep an existing stack and structure. A new site: plain `index.html` + `styles.css` + a small `main.js` (or one `index.html` with a `<style>` block when the user asks); no framework or build step unless the request needs it.
   When reviewing an existing stylesheet, use `css_inspect` with the project-relative path and page 1. Use `css_find` for conflicting declarations and `css_conditions` to choose breakpoint tests. Follow scope, layer order, selector, source order and variable definitions. Check computed styles on the target element at and around the affected viewport widths.
   When reconstructing a responsive layout, record the element that owns each measured width. If a change follows the component's inline size, establish an inline-size container on its ancestor and use a container query for its children. Check one pixel below, exactly on, and one above each measured boundary. Verify track count, span, gap and overflow separately. Keep passing styles when revising a failing rule.
3. Set the design direction before writing code. When design-taste-frontend (taste-skill) is loaded and the site is for a company, shop, café, studio, SaaS or game, run its `start.mjs deal` once for palette, type and hero and use what it gives; link at most 2 of its photos or icons by path instead of copying folders. Otherwise follow impeccable (brand register) and hallmark: one sentence describing the scene (who, where, what light, what mood), then theme (light or dark), a colour strategy (restrained: tinted neutrals + one accent; or committed: one strong colour carries 30-60% of the surface), fonts and a layout idea. Fonts: run the czek-fonts picker with the brief (`node "<czek-fonts skill directory>/scripts/pick.mjs" "<what the site is + mood>"`) and paste its link and CSS; do not pick fonts from memory, whatever the other skills suggest. Put this as a 4-6 line comment at the top of the CSS.
3b. With a reference (Framer template, site to follow): NO canvas, straight to code. `browser open` its page or preview, `browser design` (and again with mobile:true), read the measured `.czek/web/<host>/design-1440-*.json` and take section order and heights, columns, fonts, palette and radii from it (these measurements replace step 3). Your own copy and images - never copy its code, files or texts, never clone_site a Framer site. Without a reference, design on the canvas first (default whenever the design tool is available; czek-design skill): `design new`, one frame "Desktop 1440" with every section as an auto layout frame (real copy, type scale and palette from step 3) and one frame "Phone 390"; one `design screenshot` with a short question, fix what it shows (one round). The user watches the canvas live, so the design is the plan. Without the design tool, skip the canvas.
4. Build the page in one pass - with a reference from the measured JSON (write the whole index.html right away), otherwise from the frames (`design run inspect.designContext {ids}` gives sizes, colours and text in one read; `inspect.code` HTML/CSS as a start):
   - semantic HTML (header, main with purposeful sections, footer) with real, specific copy - no lorem ipsum, no "Welcome to our website"; real prices, hours and contact details where the brief implies them (invented but plausible, stated as assumptions);
   - tokens in `:root`: OKLCH colours, a spacing scale, fluid type with `clamp()` (display max <= 6rem, letter-spacing >= -0.04em), body 65-75ch, one radius;
   - page padding on every section at every width (`padding-inline: clamp(1rem, 5vw, 4rem)` or a centred container) so nothing touches the screen edge;
   - layout with varied rhythm: an asymmetric or typographic hero, Grid for 2D, Flexbox for 1D, `text-wrap: balance` on headings;
   - a map whenever the brief mentions a map, address or "how to find us": an OpenStreetMap embed, `<iframe src="https://www.openstreetmap.org/export/embed.html?bbox=<lon-0.004>,<lat-0.002>,<lon+0.004>,<lat+0.002>&layer=mapnik&marker=<lat>,<lon>" width="600" height="360" loading="lazy" title="Mapa: <place>" style="border:0">` with a "Larger map" link to `https://www.openstreetmap.org/?mlat=<lat>&mlon=<lon>#map=17/<lat>/<lon>`, using real coordinates; never an empty box or a grey "Map" placeholder;
   - images with `width`/`height` and `loading="lazy"` below the fold; without supplied photos use real photographs that fit the subject (design-taste-frontend's local photo assets, linked by path), never drawn or generated SVG illustrations of objects, people or products (the user rated a hand-drawn SVG roaster as the worst result); put hero text on a solid area or a strong scrim so it stays readable over a photo;
   - motion: one signature moment and small reveals that enhance already-visible content, `prefers-reduced-motion` alternative; load gsap-scrolltrigger or vgpu only if the brief asks for scroll effects or a GPU effect;
   - no empty image boxes: without a real image, the section is designed without one (typography, an inline SVG illustration, a quote) - never a grey or brown rectangle;
   - navigation that fits a 390 px phone: the logo stays on one line and the links either fit in one row or collapse into a menu button; two-column rows (hours, prices) keep label and value on the same line;
   - footer year = the current year (check `date +%Y`);
   - interaction states: `:hover`, `:focus-visible`, `:active`, keyboard-usable navigation (horizontal on desktop).
5. Check once with agent-browser (follow the agent-browser skill). Page URL: on Windows (Git Bash) `file:///$(cygpath -m "$PWD")/index.html`, screenshots at `"$(cygpath -w "$PWD")\shot-phone.png"`; on Linux/macOS `file://$PWD/index.html` and `"$PWD/shot-phone.png"`. Run `agent-browser open <url>`, `agent-browser set viewport 390 844 && agent-browser screenshot <shot-phone.png>`, `agent-browser set viewport 1440 900 && agent-browser screenshot --full <shot-desktop.png>`, `agent-browser errors`, and `agent-browser eval "document.documentElement.scrollWidth"` at 390 px (more than 390 = horizontal overflow). Open both PNGs with the read tool. In the same round run hallmark's sloplint once (`node "<hallmark skill directory>/scripts/sloplint.mjs" index.html`) and go through the page against `antislop-ui`. Only if agent-browser is missing, use headless Chrome/Edge (`--headless=new --screenshot=… --window-size=1440,900`; for the phone wrap the page in a 390 px iframe, since headless Chrome never renders below 500 px).
6. Judge the desktop screenshot once with critique-visual-hierarchy (entry point, eye flow, weight, emphasis; load that short skill now). Fix everything that round found in one batch of edits: sloplint FAILs, antislop-ui hits, anything off in the screenshots (edges, overflow, contrast, missing sections). Where hallmark and impeccable disagree, keep the stricter rule.
7. Last check: one phone screenshot and the scrollWidth check again (sloplint once more only if it had FAILs). Fix what is still wrong without another round, then delete the screenshots and report in a few lines (what was built, assumptions, anything left).

## Responsive layout checks (CSS coaching v11)
Use the reference or brief to decide which states exist. During the existing build and verification passes:
1. Make a compact table per sample: viewport, main inline size, hero and grid track counts, gaps, padding, featured span. Derive each component's transitions separately. Preserve intermediate states such as a two-column grid between one and three columns.
2. For a fixed outer gutter and capped width, derive total gutter G = viewport minus main width from an uncapped sample and cap C from the desktop plateau. Verify min(viewport - G, C) against every sample. When measured relative to the viewport use `width: min(calc(100vw - var(--gutter)), var(--cap))` with total gutter and cap set. Check scrollbar effects and avoid double gutters when a single card already fills main.
3. For thresholds measured on main, use `container-type: inline-size` on main and `@container` for descendants. Test one pixel below and exactly at each threshold using the actual container width. For viewport-driven layouts use viewport queries.
4. Use `minmax(0, 1fr)`, shrinkable children and `overflow-wrap: anywhere` for long tokens. Span two tracks only in the intended state (e.g. at three columns), counting the internal gap. At 320px check document scrollWidth and long unbroken text without hiding overflow.
5. Match sampled RGB values exactly when reconstructing. Put persistent state colors and keyboard focus styles outside breakpoint queries. Tab through links and controls, verify `:focus-visible` on the focusable element itself and match the observed outline width. Never suppress focus without a visible replacement.

## Quality bar
- Someone could not tell at a glance that AI made it: distinct palette and type, no template look - not a default dark or cream page with Inter.
- Body text contrast >= 4.5:1, large text >= 3:1 (compute it, do not guess).
- No horizontal scroll, no overflowing headings and no text touching the screen edge at 375 px; layout holds from 375 to 1440 px.
- One consistent radius, spacing from the scale, at most two font families.
- Every section the user asked for is present and filled; the map (if asked) actually shows the place.
- Every link and button has a visible focus state and a meaningful label; images have alt text.

## Verify before saying done
- The last phone screenshot was inspected with the read tool after the last change and scrollWidth at 390 px is 390.
- sloplint reports no FAIL; `agent-browser errors` shows no console errors; referenced files exist.
- Every section from step 1 is on the page; contrast pairs for body text and buttons were calculated.

## Avoid
- Gradients as decoration, gradient text, glassmorphism, neon glow.
- Emoji as icons, icons inside rounded squares, identical card grids, the big-number "hero metric" block.
- Tiny uppercase eyebrow labels or 01/02/03 numbers above every section.
- Coloured side-stripe borders on cards, quotes or callouts.
- Cream/beige near-white page backgrounds by default; grey text on coloured backgrounds.
- Placeholder copy or boxes, broken image paths, external images you cannot verify, wrong year in the footer.
- Committing, pushing or deploying unless the user asks.
