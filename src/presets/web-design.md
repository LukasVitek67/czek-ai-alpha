<!-- Plán presetu „Web design“: 26. 11. 2026 přepsal Claude Opus 5.5 podle zpětné vazby uživatele (první verze od openai/gpt-oss-120b měla neexistující příkazy a žádné ověření pohledem). 3. 12. zkrácen po A/B (docs/research/2026-12-03-canvas-ab): běh narazil na 30 min (10 skills na začátku, 4 kola snímků, 12× sloplint) → rozpočet kroků, jedno kolo kontrol, mapa. 5. 12. podle hodnocení uživatele (C nejlepší: čistá stránka se skutečnou fotkou; B s kreslenou SVG ilustrací otřesné) bez řádku „výchozí by bylo X“ a se skutečnými fotkami místo SVG. 5. 12. zkrácen po A/B (docs/research/2026-12-05-design-skills): běh B narazil na 25 min – 15× skripty taste-skillu, stavba i kontrola přes subagenty (6,5 + 11 min), stránka psaná po kusech přes cat → přetečení kontextu, cygpath na Linuxu. 19. 12. přepsán podle rozboru Lovable a článku Unhobbling agent harnesses (docs/research/2026-12-19-kvalita): pevný postup o 7 krocích → cíl, pořadí vzhled–fotky–tokeny–komponenty–stavba; kontrolu v prohlížeči dělá czek-ai samo. tools/presets-generate.js ho bez --force nepřepíše. -->
## Goal of this mode
A website that looks designed by a person with taste and works when the user opens it: one clear look, real photographs, specific copy, every section the user named. Aim to finish in about 10 minutes.

## Plan
1. Choose a visual direction specific to the audience, objective and content. For a new website, start with an original composition. Use `photos` if real photography helps, and choose type, colours and spacing for the brief.
2. **Make the design visible.** For a new website call `design draft` with a 1440 px desktop and 390 px phone board. Pass both boards as objects with actual headings, action labels, content and deliberate placement. The draft returns a rendered preview of each board. For an existing FigCraft file use `design batch` in the matching document. `design status` is read-only. Inspect the rendered frames returned by the draft. For an existing document, render changed frames using `design screenshot`. Use the saved design as the implementation reference. Respect requests to skip the canvas. If the editor is unavailable, state that briefly and continue.
3. **Implement from scratch by default.** Write semantic HTML and custom CSS derived from the canvas. Pick a layout and responsive transitions that fit the content. Use the existing stack for edits. Use `site_start` or a starter repository only when the user asks for a starter. Use the user's photos, copy and assets first. Mark stock photos as illustrative. Avoid invented facts when business details are missing.
4. **Verify the real site.** Open at desktop and mobile sizes. Check headings, primary action, navigation, keyboard focus, forms, image load, overflow and any interactions. Fix failures before finishing.

With an explicitly provided reference, inspect it at desktop and mobile sizes first. Use it as direction for an original layout and preview the result in FigCraft. Follow the Framer workflow only when Framer is selected.

When reviewing an existing stylesheet, use `css_inspect` with the project-relative path and page 1. Use `css_find` for conflicting declarations and `css_conditions` to choose breakpoint tests. Follow scope, layer order, selector, source order and variable definitions. Check computed styles on the target element at and around the affected viewport widths.
When reconstructing a responsive layout, record the element that owns each measured width. If a change follows the component's inline size, establish an inline-size container on its ancestor and use a container query for its children. Check one pixel below, exactly on, and one above each measured boundary. Verify track count, span, gap and overflow separately. Keep passing styles when revising a failing rule.
Address or "how to find us" in the brief: a map whenever the brief mentions a map, address or "how to find us": an OpenStreetMap embed, `<iframe src="https://www.openstreetmap.org/export/embed.html?bbox=<lon-0.004>,<lat-0.002>,<lon+0.004>,<lat+0.002>&layer=mapnik&marker=<lat>,<lon>" width="600" height="360" loading="lazy" title="Mapa: <place>" style="border:0">` with a "Larger map" link to `https://www.openstreetmap.org/?mlat=<lat>&mlon=<lon>#map=17/<lat>/<lon>`, using real coordinates; never an empty box or a grey "Map" placeholder;

## Responsive layout checks (CSS coaching v11)
Use the reference or brief to decide which states exist. During the existing build and verification passes:
1. Make a compact table per sample: viewport, main inline size, hero and grid track counts, gaps, padding, featured span. Derive each component's transitions separately. Preserve intermediate states such as a two-column grid between one and three columns.
2. For a fixed outer gutter and capped width, derive total gutter G = viewport minus main width from an uncapped sample and cap C from the desktop plateau. Verify min(viewport - G, C) against every sample. When measured relative to the viewport use `width: min(calc(100vw - var(--gutter)), var(--cap))` with total gutter and cap set. Check scrollbar effects and avoid double gutters when a single card already fills main.
3. For thresholds measured on main, use `container-type: inline-size` on main and `@container` for descendants. Test one pixel below and exactly at each threshold using the actual container width. For viewport-driven layouts use viewport queries.
4. Use `minmax(0, 1fr)`, shrinkable children and `overflow-wrap: anywhere` for long tokens. Span two tracks only in the intended state (e.g. at three columns), counting the internal gap. At 320px check document scrollWidth and long unbroken text without hiding overflow.
5. Match sampled RGB values exactly when reconstructing. Put persistent state colors and keyboard focus styles outside breakpoint queries. Tab through links and controls, verify `:focus-visible` on the focusable element itself and match the observed outline width. Never suppress focus without a visible replacement.

## Quality bar
- The first screen shows a real photo or the product, what it is, and one action.
- Could not be another business with the name changed: real street names, prices, hours, people.
- No two neighbouring sections share a layout; not everything is centred.
- Text contrast at least 4.5:1, buttons included; nothing scrolls sideways at 375 px.
- Two font families at most, one radius, one accent colour.

## Verify before saying done
- Every section from the brief is on the page, every link and button does something.
- Images exist in the project, have `width`, `height` and alt text; the year in the footer is the current one.
- All copy is in the user's language, without words from another one.

## Avoid
- Gradients, glass, neon glow, purple, emoji, icons in tinted circles or squares.
- Three equal cards in a row, big-number blocks, uppercase labels above headings, coloured side stripes.
- Invented ratings, logos and testimonials presented as real; lorem ipsum.
- Committing, pushing or deploying unless the user asks.
