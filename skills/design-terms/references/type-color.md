# Typography, colour and layout terms

Ten design terms explained in plain words, each with working CSS. All selectors use the `.dt-` prefix so they do not clash with a site's own styles.

## Kerning
**What:** Kerning is the small space adjusted between two specific letters, like "A" and "V", so they look evenly spaced. Fonts store these pair adjustments inside them.
**Why it matters:** Without kerning, pairs such as "AV" or "To" leave a visible gap that makes the text look loose or uneven.
**Do it:** Turn kerning on for all text (it is normally on already). For a logo or a large heading, tighten one pair by putting the first letter in a span and setting `letter-spacing` on that span.

```css
.dt-kerning {
  font-kerning: normal;                 /* apply the font's kern pairs */
  font-feature-settings: "kern" 1;      /* explicit OpenType kern feature */
  text-rendering: optimizeLegibility;
}

.dt-kern-pair {
  letter-spacing: -0.06em;              /* pulls the next letter closer */
}
```

```html
<h1 class="dt-kerning"><span class="dt-kern-pair">A</span>V Studio</h1>
```

**Check:** In DevTools, set `font-kerning: none` on the heading and compare its width in the Computed panel or with `el.getBoundingClientRect().width` in the console. "AV" should be narrower with kerning on. Metric kerning uses fixed pair values from the font; optical kerning is adjusted by eye by the type designer, so you rarely need to change it.

## Tracking
**What:** Tracking is the even space added or removed between all letters in a block of text. It is set with `letter-spacing`.
**Why it matters:** Big headings look crowded when they are too loose, and small all-caps labels look cramped when they are too tight.
**Do it:** Tighten large headings by about -0.01em to -0.03em. Loosen all-caps small labels by +0.04em to +0.1em. Leave body text at `normal`.

```css
.dt-tracking-heading {
  font-size: 3.5rem;
  letter-spacing: -0.02em;
}

.dt-tracking-label {
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.dt-tracking-body {
  letter-spacing: normal;
}
```

**Check:** Look at the heading at 100% zoom. Letters should not touch or merge. For labels, the gaps between capitals should look open but still grouped as words. Read the computed `letter-spacing` value in DevTools to confirm it is in em.

## Leading
**What:** Leading is the vertical space between lines of text. In CSS it is `line-height`, and a unitless number such as `1.5` means "1.5 times the font size".
**Why it matters:** Too little leading makes lines run together and hard to track. Too much makes a paragraph look like separate lines.
**Do it:** Use 1.4 to 1.6 for body text and 1.05 to 1.25 for headings. Longer lines need more leading, so raise it a little when the measure is wide.

```css
.dt-leading-body {
  font-size: 1rem;
  line-height: 1.5;
  max-width: 65ch;
}

.dt-leading-heading {
  font-size: 2.5rem;
  line-height: 1.1;
}

.dt-leading-wide {
  line-height: 1.6;
  max-width: 90ch;
}
```

**Check:** In DevTools, select the paragraph and read the Computed `line-height`. Measure the distance between two baselines with a ruler or the Layout panel. The result should be about 1.4 to 1.6 times the font size for body text.

## x-height
**What:** x-height is the height of the lowercase letter "x", which is the height of most lowercase letters such as "a", "e" and "o". It is the main "body" of the letter.
**Why it matters:** Fonts with a large x-height stay readable at small sizes. When a fallback font has a different x-height, the page changes size and feel when the web font finishes loading.
**Do it:** Use `font-size-adjust` with the font's x-height ratio (0.53 is a common value) so the fallback matches the main font. For fallback fonts, use `size-adjust` in an `@font-face` rule so the sizes are close.

```css
.dt-xheight-body {
  font-family: "Dt Inter", "Dt Arial Fallback", system-ui, sans-serif;
  font-size: 1rem;
  font-size-adjust: ex-height 0.53;
}

@font-face {
  font-family: "Dt Arial Fallback";
  src: local("Arial");
  size-adjust: 105%;                    /* example value, measure and tune */
}
```

**Check:** Put a letter "x" in a span, then compare its height with `font-size` in DevTools. Compare the main font and the fallback by setting the font family in DevTools. The text blocks should be about the same height and width.

## Line length
**What:** Line length (measure) is how many characters fit on one line of text.
**Why it matters:** Lines of 45 to 75 characters are easiest to read. Very long lines make the eye lose its place when it returns to the start of the next line.
**Do it:** Limit paragraph width with `max-width: 65ch`. The `ch` unit is the width of the "0" character, so it tracks the font size.

```css
.dt-measure {
  max-width: 65ch;
}
```

```html
<article class="dt-measure">
  <p>Paragraph text goes here. It wraps at about 65 characters per line.</p>
</article>
```

**Check:** Paste a paragraph into any text field and count characters per line. In the console, run `document.querySelector('.dt-measure').getBoundingClientRect().width / parseFloat(getComputedStyle(document.querySelector('.dt-measure')).fontSize)` to see the width in roughly ems. Lines should hold 45 to 75 characters.

## Widow
**What:** A widow is a single word left alone on the last line of a paragraph. An orphan is a single word left alone on the first line of a paragraph, or of a column. Both look untidy.
**Why it matters:** A lone word at the end of a heading or paragraph looks like a mistake and wastes space.
**Do it:** Use `text-wrap: balance` for headings so lines are evened out. Use `text-wrap: pretty` for paragraphs so the last line gets at least two words. For a fixed phrase, join the last two words with `&nbsp;`.

```css
.dt-widow-heading {
  text-wrap: balance;
}

.dt-widow-para {
  text-wrap: pretty;
}
```

```html
<h2 class="dt-widow-heading">A heading that would otherwise leave one word alone</h2>
<p class="dt-widow-para">Sentence that ends with two short words&nbsp;here.</p>
```

**Check:** Resize the browser window slowly and watch the last line of each paragraph. There should never be a single word alone. Where `text-wrap` is not supported, the `&nbsp;` join still works.

## Tabular numbers
**What:** Tabular numbers are digits that all have the same width. Normal (proportional) digits change width, so "1" is narrower than "8".
**Why it matters:** When a number updates (a price, timer or counter), proportional digits make the text jump sideways. Tabular digits keep columns lined up.
**Do it:** Set `font-variant-numeric: tabular-nums` on numbers in tables, prices, timers and counters. Add `lining-nums` so digits sit on the baseline and are the same height as capitals.

```css
.dt-num-table,
.dt-num-price,
.dt-num-timer {
  font-variant-numeric: tabular-nums lining-nums;
}

.dt-num-table td {
  text-align: right;
}
```

```html
<table class="dt-num-table">
  <tr><td>111</td><td>€ 1 240</td></tr>
  <tr><td>888</td><td>€ 9 860</td></tr>
</table>
```

**Check:** In the console, run `[...document.querySelectorAll('.dt-num-table td')].map(td => td.getBoundingClientRect().width)` on the number cells with different digits. With tabular numbers, a "111" cell and a "888" cell of the same length have the same width. Without them, they differ.

## Optical centre
**What:** The optical centre is the spot that looks centred to the eye. It sits slightly above the true geometric centre of a box, and round or pointed shapes often need a further nudge.
**Why it matters:** Content that is mathematically centred can look like it sits too low. A play triangle centred in a circle looks like it leans left.
**Do it:** Move content up about 3% to 5% of its own height inside a box. Shift play or triangle icons right about 5% to 8% of their own width.

```css
.dt-optical-box {
  display: grid;
  place-items: center;
  width: 200px;
  height: 200px;
  border: 1px solid #ccc;
}

.dt-optical-up {
  transform: translateY(-4%);           /* % is of the element's own height */
}

.dt-play {
  display: grid;
  place-items: center;
  width: 96px;
  height: 96px;
  border: 0;
  border-radius: 50%;
  background: #111;
  color: #fff;
  cursor: pointer;
}

.dt-play svg {
  width: 40px;
  height: 40px;
  fill: currentColor;
  transform: translateX(7%);            /* % is of the svg's own width */
}
```

```html
<div class="dt-optical-box">
  <button class="dt-play" aria-label="Play">
    <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
  </button>
</div>
```

**Check:** Look at the play button with and without `transform` in DevTools (toggle the rule). The triangle should look centred in the circle, not pushed left. Compare the triangle against the circle's edge; the gap on the left and right should look equal to the eye.

## OKLCH
**What:** OKLCH is a colour format with three parts: L (lightness, 0 to 1), C (chroma, how strong the colour is) and H (hue angle, 0 to 360). It is perceptually uniform, so equal steps look equally far apart to human eyes.
**Why it matters:** In HSL, a "yellow" and a "blue" at the same lightness look very different. In OKLCH, the same L looks about equally light across hues, so palettes stay balanced.
**Do it:** Build a palette by keeping C and H the same and stepping L. Give each step a hex fallback inside an `@supports` check. Use `color-mix(in oklch, ...)` for tints.

```css
:root {
  --dt-brand-100: #e6eefa;
  --dt-brand-300: #a9c4ea;
  --dt-brand-500: #3f7fd6;
  --dt-brand-700: #2a4f8a;
  --dt-brand-900: #1a2d4f;
}

@supports (color: oklch(0 0 0)) {
  :root {
    --dt-brand-100: oklch(0.95 0.04 250);
    --dt-brand-300: oklch(0.80 0.09 250);
    --dt-brand-500: oklch(0.62 0.16 250);
    --dt-brand-700: oklch(0.45 0.12 250);
    --dt-brand-900: oklch(0.28 0.07 250);
  }
}

.dt-swatch {
  background: var(--dt-brand-500);
}

.dt-tint {
  background: #dbe6f7;                  /* fallback */
  background: color-mix(in oklch, var(--dt-brand-500) 20%, white);
}
```

The hex fallbacks are approximate. Recompute them with a colour tool if exact matches matter.

**Check:** In DevTools, click a colour swatch in the Styles panel; the picker shows OKLCH values. Set `--dt-brand-300` and `--dt-brand-500` side by side and compare: their lightness should look like steps, not jumps. Check the `@supports` block by looking at Computed `background-color` in a current browser.

## Layout shift
**What:** Layout shift is when content moves on screen while the page is still loading, for example an image pushes text down after it arrives. The CLS (Cumulative Layout Shift) metric measures how much this happens. A score under 0.1 is good.
**Why it matters:** Users click the wrong button or lose their place when the page jumps under them.
**Do it:** Reserve space before content loads. Give images and embeds `width` and `height` attributes, or `aspect-ratio` in CSS. Use `font-display: optional` or a size-adjusted fallback font. Use skeletons with a fixed height. Never insert a banner above existing content.

```css
.dt-img {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 16 / 9;
  object-fit: cover;
}

.dt-skeleton {
  height: 240px;                        /* same height as the loaded card */
  background: #e5e7eb;
  border-radius: 8px;
}

@font-face {
  font-family: "Dt Inter";
  src: url("fonts/inter.woff2") format("woff2");  /* replace with your font file */
  font-display: optional;
}

@font-face {
  font-family: "Dt Arial Fallback";
  src: local("Arial");
  size-adjust: 100%;
  ascent-override: 90%;
  descent-override: 22%;
  line-gap-override: 0%;
}
```

```html
<img class="dt-img" src="photo.jpg" width="1600" height="900" alt="Photo">
```

Measure CLS in the page with this snippet (Chromium browsers):

```js
let cls = 0;
new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    if (!entry.hadRecentInput) cls += entry.value;
  }
  console.log('CLS so far:', cls.toFixed(4));
}).observe({ type: 'layout-shift', buffered: true });
```

**Check:** Run the snippet, reload the page and read the console. Under 0.1 is good. In DevTools, open the Performance panel, record a reload, and look for "Layout Shift" markers. Run Lighthouse for a full CLS score.
