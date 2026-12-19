---
name: czek-look
description: Makes a website look designed instead of generated, the way Lovable-style builders do it - one look first, real photos, a token set, styled components, then build. Use for any landing page, company, shop, café, portfolio or product page, and when a page "looks AI-made", empty or boring.
---

# Why some generated sites look good

Builders with good-looking output (Lovable is the best known) do four things before writing sections. The look comes from these, not from decoration:

1. **They commit to one look.** One named direction that fits the subject, kept on every section.
2. **They use real pictures.** A page about a place, food, product or people without a photo reads as a template.
3. **They define tokens first**, and every colour, radius, space and shadow in the page refers to a token. That is why everything matches.
4. **They style components once** (button, card, field, nav with all their states) and reuse them.

# How to do it

In czek-ai the `site_start` tool does photos, tokens and components in one call; then write `index.html` with its classes and put your effort into the content and one idea of its own. Outside czek-ai run `node "${CLAUDE_SKILL_DIR}/scripts/start.mjs" --dir . "<what the site is and its mood>" "coffee shop interior:1:wide; espresso machine:1"` (add `--dark` for a dark place): same result. For a browser game: `node "${CLAUDE_SKILL_DIR}/scripts/start-game.mjs" --dir . first|top|side` writes a finished engine and prints how to use it. With the user's own design, follow the steps below.

**Look.** Write one line: who comes here, in what mood, and what they should remember. Then pick a layout idea from the table that fits; a centred heading, a centred button and centred lists below is the template to avoid.

| Subject | Opening | Below |
|---|---|---|
| café, restaurant, shop, hotel | photo fills one half to the screen edge, name and one fact (where, open until) on the other | menu as a two-column price list beside a tall photo; opening hours next to the address |
| craftsman, service, clinic | large sentence saying what they do and where, photo of the work under it, phone number visible | jobs as photo + two lines, then price or process as a plain list |
| portfolio, studio | the work itself, big, name small | uneven grid of 2 sizes, project title under the image |
| product, app | one sentence, one button, real screenshot large | one feature per row, text and picture changing sides |
| event, school, club | date, place and the one action in large type | programme as a table, people as small photos |

**Photos.** Use the user's photos if there are any. Otherwise the `photos` tool (or `node "${CLAUDE_SKILL_DIR}/scripts/photos.mjs" --dir . "coffee shop interior:1:wide" "espresso machine:2"`): one call for a wide opening photo and 2-4 details. It also prints a colour set taken from the photos. Give photos different sizes; one large is better than six small.

**Tokens.** In `:root`: the colour set (background, surface, line, ink, muted, one accent, text on accent), the fonts from `czek-fonts`, 4-5 text sizes, a spacing scale, one radius. No raw colour values below `:root`. The accent belongs to the main button, links and one highlight.

**Components.** Style `.button` (main and quiet), `.field`, card and nav once, with hover, `:focus-visible`, pressed, disabled and error states.

**Build.** Change the rhythm between sections: width, number of columns, background (`--bg`, `--surface`, one section in the accent or dark), side of the photo. Text aligned left; centre only a short line. Body text 17-18 px, the main heading at least three times larger. Write concrete copy in the user's language: names, prices, hours, streets.

# Is it good?

Open it at 1440 and 390 px and answer: What do I see first, and is it the right thing? Do two neighbouring sections have the same layout? Would the page still make sense for a different business if I changed the name? Is every text readable? Fix what fails, once.

Leave out what makes pages look generated: gradients, glass, glow, purple, emoji, an icon in a tinted circle above every heading, three equal cards in a row, small uppercase labels above headings, invented ratings and numbers.
