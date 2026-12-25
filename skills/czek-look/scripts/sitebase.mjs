// Základ stylů pro nový web (nástroj site_start): proměnné + hotové komponenty a rozvržení. Model pak píše hlavně HTML a texty.
// Proč: Lovable nezačíná od prázdného souboru, ale od nastylovaných komponent. Slabší model od nuly napsal celý web na 2–4 kB
// bez stylů (19. 12.); s tímhle základem stačí stejné množství textu na hotově vypadající stránku.
// Čtyři povahy, ať dva weby nemají stejnou kostru; vybírá ji otisk popisu (siteTool).
export const CHARACTERS = {
  split: { opening: 'open-split', css: '' },
  frame: { opening: 'open-photo', css: `
/* character: frame */
.top { flex-direction: column; justify-content: center; text-align: center; padding-block: 1.75rem 1.1rem; position: static; } .name { font-size: 2.4rem; } .top nav { justify-content: center; }
.open-photo { margin: 0 var(--edge); } .open-photo > div { margin: 0 auto; max-width: 44rem; border-radius: var(--radius) var(--radius) 0 0; }
.side { grid-template-columns: minmax(0, 1fr); gap: 1.5rem; } .side > h2 { border-bottom: 3px solid var(--ink); padding-bottom: .8rem; margin: 0; } .tint { margin-inline: var(--edge); padding-inline: clamp(1.25rem, 4vw, 4rem); } .tint + .tint:not(.tint + .tint + .tint) { background: var(--surface); margin-top: 1rem; }
.photos { padding-inline: var(--edge); } .photos img:nth-child(n of img) { grid-column: span 6; } .photos img:only-of-type { grid-column: 1 / -1; } .photos > :not(img, figure) { padding-inline: 0; }
` },
  poster: { opening: 'open-type', css: `
/* character: poster */
:root { --radius: 0px; } .top { border-bottom: 3px solid var(--ink); } h2 { font-size: clamp(2.1rem, 4.4vw, 3.75rem); line-height: 1; }
.open-type { background: var(--accent); color: var(--on-accent); padding-bottom: clamp(2.5rem, 5vw, 5rem); } .open-type .lead { color: inherit; } .open-type .button { background: var(--on-accent); color: var(--accent); border-color: var(--on-accent); } .open-type .button:is(.quiet, .outline, .secondary, .ghost), .open-type .actions .button + .button:not(.primary) { background: transparent; color: var(--on-accent); }
.strong { background: var(--accent); color: var(--on-accent); } .strong .button { background: var(--on-accent); color: var(--accent); border-color: var(--on-accent); }
.rows li { border-top: 2px solid var(--ink); font-size: 1.2rem; } .strong .rows li { border-color: currentColor; } .side { grid-template-columns: minmax(0, 8fr) minmax(0, 4fr); } .side > h2 { grid-column: 2; grid-row: 1; text-align: right; }
` },
  soft: { opening: 'open-split', css: `
/* character: soft */
:root { --radius: 18px; } .top { border: 0; padding-block: 1.4rem; } .button { border-radius: 999px; padding-inline: 1.8rem; } input, select, textarea { border-radius: 10px; }
.open-split { grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); padding: 0 var(--edge); min-height: min(74vh, 42rem); } .open-split > div { align-self: center; padding: 2rem clamp(1.5rem, 4vw, 4rem) 2rem 0; } .open-split > img { border-radius: var(--radius); } .open-split > img:first-child { order: 2; }
.tint, .strong { margin-inline: var(--edge); border-radius: calc(var(--radius) * 1.5); padding-inline: clamp(1.25rem, 4vw, 4rem); } .tint + .strong, .strong + .tint { margin-top: 1rem; } .tint + .tint:not(.tint + .tint + .tint) { background: var(--surface); margin-top: 1rem; }
.photos { padding-inline: var(--edge); } .photos > :not(img, figure) { padding-inline: 0; } .photos img { border-radius: var(--radius); } .side { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); }
` },
};
export const pickCharacter = (about) => { const k = Object.keys(CHARACTERS); return k[[...String(about)].reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0, 2166136261) % k.length]; };
export const baseCss = ({ colors, font, character = 'split' }) => `/* Base from czek-ai. Change it freely: it is your stylesheet now. Colours come from the photos. */
@import url("${font.link}");
:root {
  ${colors.replace(/; /g, ';\n  ')}
  --font-display: ${font.display}; --font-body: ${font.body};
  --radius: 4px; --gap: clamp(1.25rem, 3vw, 2.5rem); --edge: clamp(1.25rem, 5vw, 5rem); --space: clamp(4rem, 9vw, 8rem);
}
*, *::before, *::after { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 5rem; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 400 1.0625rem/1.6 var(--font-body); -webkit-font-smoothing: antialiased; }
h1, h2, h3, .name { font-family: var(--font-display); font-weight: ${font.weight}; text-wrap: balance; margin: 0; }
h1 { font-size: ${font.h1}; line-height: ${font.lh1}; letter-spacing: ${font.tracking}; }
h2 { font-size: ${font.h2}; line-height: 1.1; letter-spacing: ${font.tracking}; margin-bottom: 1.5rem; }
h3 { font-size: ${font.h3}; line-height: 1.25; }
p { margin: 0 0 1rem; max-width: 62ch; text-wrap: pretty; }
img { display: block; max-width: 100%; height: auto; }
a { color: inherit; text-underline-offset: .2em; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
.lead { font-size: 1.25rem; line-height: 1.5; color: var(--muted); }
small { font-size: .9375rem; } .small { font-size: .9375rem; color: var(--muted); }

/* top bar */
.top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem 2rem; padding: 1rem var(--edge); border-bottom: 1px solid var(--line); background: var(--bg); position: sticky; top: 0; z-index: 5; }
.name { font-size: ${font.name}; text-decoration: none; }
.top nav { display: flex; align-items: center; flex-wrap: wrap; gap: .25rem 1.5rem; }
.top nav a:not(.button) { text-decoration: none; padding: .4rem 0; border-bottom: 2px solid transparent; }
.top nav a:not(.button):hover { border-color: var(--accent); }

/* buttons */
.button { display: inline-block; padding: .8rem 1.5rem; border: 2px solid var(--accent); border-radius: var(--radius); background: var(--accent); color: var(--on-accent); font: 600 1.0625rem/1.2 var(--font-body); text-decoration: none; cursor: pointer; transition: filter .15s, background .15s; }
.button:hover { filter: brightness(1.12); } .button:active { filter: brightness(.92); } .button[disabled] { opacity: .5; cursor: default; }
.button:is(.quiet, .outline, .secondary, .ghost), .actions .button + .button:not(.primary) { background: transparent; color: var(--accent); }
.actions { display: flex; flex-wrap: wrap; gap: .75rem; margin-top: 2rem; }

/* openings: pick one */
.open-split { display: grid; grid-template-columns: minmax(0, 6fr) minmax(0, 6fr); min-height: min(80vh, 46rem); }
.open-split > div { align-self: end; padding: var(--space) var(--edge) clamp(2.5rem, 5vw, 4.5rem); }
.open-split > img { width: 100%; height: 100%; object-fit: cover; }
.open-photo { position: relative; display: grid; align-items: end; min-height: min(86vh, 50rem); }
.open-photo > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.open-photo > div { position: relative; z-index: 1; background: var(--bg); padding: clamp(1.75rem, 4vw, 3.5rem) var(--edge); max-width: 46rem; border-radius: 0 var(--radius) 0 0; }
.open-type { padding: var(--space) var(--edge) var(--gap); }
.open-type h1 { font-size: clamp(3.25rem, min(11vw, 15svh), 9.5rem); max-width: 14ch; }
.open-type + img, .wide { width: 100%; max-height: 38rem; object-fit: cover; }
h1 + p { margin-top: 1.25rem; } * + h1 { margin-top: .3em; }

/* sections: change the kind from one to the next */
section { padding: var(--space) var(--edge); }
.open-split, .open-photo { padding: 0; } .tint { background: var(--surface); } .tint + .tint:not(.tint + .tint + .tint) { background: var(--bg); }
:is(body, main):not(:has(.tint, .strong)) > section:nth-of-type(3n):not(.photos, [class*=open-]) { background: var(--surface); }
.strong { background: var(--ink); color: var(--bg); } .strong .small, .strong .lead, .strong small { color: inherit; opacity: .8; } .strong .button { background: var(--bg); color: var(--ink); border-color: var(--bg); } .strong .button:is(.quiet, .outline, .secondary, .ghost), .strong .actions .button + .button:not(.primary) { background: transparent; color: inherit; border-color: currentColor; }
.side { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 8fr); gap: var(--gap); }
.half { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--gap); align-items: start; }
.half > img, .half > figure img { width: 100%; height: 100%; max-height: 44rem; object-fit: cover; border-radius: var(--radius); }
.flip > :first-child:not(h2) { order: 2; } .half > .columns, .side > .columns { grid-column: 1 / -1; }
.photos { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: .75rem; padding-inline: 0; }
.photos img { width: 100%; height: clamp(14rem, 34vw, 30rem); object-fit: cover; grid-column: span 5; } .photos img:nth-child(4n + 1 of img), .photos img:nth-child(4n of img) { grid-column: span 7; } .photos img:only-of-type { grid-column: 1 / -1; }
.photos:has(> img:nth-of-type(3):last-of-type) img:nth-child(n of img) { grid-column: span 4; }
.photos > :not(img, figure) { grid-column: 1 / -1; padding-inline: var(--edge); } .photos > :is(figure, div:has(> img)) { margin: 0; padding: 0; grid-column: span 6; } .photos > :is(figure, div) img { grid-column: auto; } .photos > div > img + * { margin-top: .75rem; } .photos figcaption { padding: .6rem 0 0; font-size: .9375rem; color: var(--muted); }


.side > .map, .side > iframe { grid-column: 1 / -1; } .photos:has(> figure, > div > img) { padding-inline: var(--edge); } section .photos.photos { padding-inline: 0; }
/* lists: prices, hours, programme, contact */
.rows, .rows ul, .columns ul { list-style: none; margin: 0; padding: 0; }
.rows li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .1rem 1.5rem; padding: .9rem 0; border-top: 1px solid var(--line); }
.rows li > :last-child:not(:only-child) { font-variant-numeric: tabular-nums; } .rows b { font-weight: 600; } .rows small { grid-column: 1 / -1; color: var(--muted); font-size: .9375rem; }
.columns { columns: 2; column-gap: var(--gap); } .columns li { break-inside: avoid; } .columns h3 { break-after: avoid; margin-bottom: .6rem; } .columns ul + h3 { margin-top: 2rem; }
.columns:has(> div + div) > div { break-inside: avoid; padding-bottom: 2rem; } .columns > div > h3:first-child { margin-top: 0; } p + .columns { margin-top: 2.25rem; }
.rows + h3, .columns + h3 { margin-top: 2.5rem; } h3 + .rows { margin-top: .75rem; } h3 + form, .rows + form { margin-top: 1.25rem; }

/* forms */
form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.1rem var(--gap); max-width: 46rem; }
label { display: grid; gap: .35rem; font-weight: 600; } .full, form > .button, form > p { grid-column: 1 / -1; } form > .button { justify-self: start; }
input, select, textarea { width: 100%; padding: .75rem .85rem; border: 1px solid var(--muted); border-radius: var(--radius); background: var(--bg); color: var(--ink); font: inherit; font-weight: 400; }
textarea { min-height: 7rem; resize: vertical; } input:user-invalid, select:user-invalid { border-color: #b3261e; border-width: 2px; }
.done { padding: 1.25rem 1.5rem; border: 2px solid var(--accent); border-radius: var(--radius); font-weight: 600; }
.map { width: 100%; height: 24rem; border: 0; border-radius: var(--radius); background: var(--surface); }

footer { display: flex; flex-wrap: wrap; gap: 1rem 3rem; justify-content: space-between; padding: 2.5rem var(--edge); border-top: 1px solid var(--line); font-size: .9375rem; color: var(--muted); }

${CHARACTERS[character].css}
@media (max-width: 52rem) {
  .open-split, .side, .half, form { grid-template-columns: minmax(0, 1fr); } .open-split > img { order: -1; height: 46vh; } .open-split > div { padding-block: 2rem 3rem; }
  .flip > :first-child, .side > h2 { order: 0; grid-column: auto; grid-row: auto; text-align: left; } .tint { margin-inline: 0; } .open-photo { margin: 0; }
  .open-split { padding: 0; } .open-split > div { padding-inline: var(--edge); } .open-split > img { border-radius: 0; } .columns { columns: 1; } .photos img, .photos img:nth-child(n of img), .photos:has(> img:nth-of-type(3):last-of-type) img:nth-child(n of img), .photos > :is(figure, div:has(> img)) { grid-column: span 12; } .photos img { height: 60vw; } .open-photo { padding-top: 52vh; min-height: 0; } .open-photo > img { height: 56vh; bottom: auto; }
}
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } * { transition: none !important; } }
`;

export const guide = (css, character = 'split') => `How to use ${css} (write index.html now, in one write call):
- \`<link rel="stylesheet" href="${css}">\`, \`<html lang>\` of the user's language, viewport meta.
- \`<header class="top"><a class="name" href="#">Name</a><nav><a href="#x">…</a></nav></header>\`
- Opening: this stylesheet is made for \`${CHARACTERS[character].opening}\`; use another one only when the photo does not suit it. The three are: \`<div class="open-split"><div><h1>…</h1><p class="lead">…</p><div class="actions"><a class="button" href="#…">…</a></div></div><img …></div>\` (a second button there gets an outline by itself); or \`open-photo\` (same content, img first: text on a panel over a full-width photo); or \`open-type\` (huge text, then a photo below as its next sibling).
- \`<section id>\` for every part the user named, 5-8 in total. Change the arrangement each time: \`<section class="side"><h2>…</h2><div>…</div></section>\` (heading left, content right), \`<section class="half tint">\` with a photo and text (add \`flip\` to swap), \`<section class="strong half">\`, \`<section class="photos">\` with 2-4 images only.
- Prices, hours, contact: \`<ul class="rows"><li><b>Item</b><span>65 Kč</span><small>one specific line about it</small></li></ul>\`; long price lists \`class="rows columns"\`, grouped under \`<h3>\`.
- Map, when an address matters: \`<iframe class="map" title="…" src="https://www.openstreetmap.org/export/embed.html?bbox=<lon-0.004>,<lat-0.002>,<lon+0.004>,<lat+0.002>&layer=mapnik&marker=<lat>,<lon>"></iframe>\` with the real coordinates, beside the contact rows in a \`half\` section.
- Form: \`<form><label>Name <input name required></label>… <label class="full">…</label><button class="button">…</button></form>\`, in a \`<script>\`: on submit preventDefault and \`form.outerHTML = '<p class="done">…</p>'\` repeating what was sent (use textContent for user input).
- These are stock photos, not pictures of this business: never caption them as its own work, room or staff (a "our work" section gets neutral captions such as the material or technique), and tell the user at the end which photos to replace with their own.
- Use every photo you got, each of them once: one in the opening, the others in \`half\` or \`photos\` sections between the lists.
- Content decides whether it looks real: 10-16 items in a menu or price list grouped by kind, each with a specific detail; a short story with names, years and streets; opening hours for each day; address, phone, e-mail. Write it all, in the user's language, 150-300 lines of HTML.
- For work samples or team photos that are stock, write a short visible note in that section (Czech: "Ilustrační foto").
- Want something the base lacks? Add it at the end of ${css} using its variables.`;
