---
name: visual-textures
description: Procedural textures and image treatments in pure CSS, SVG filters and canvas (no image files) - felt, fluted glass, thermal gradients, water ripples, speckled graphite, single-hue landscapes, blueprint grids, halftone, grainy gradients, grass, dithered images, paper, contour lines, cloud sky, pixel mosaics, lens distortion, stippled gradients, square-dot grids, blurred photos, iridescent shapes, impressionist paintings, ASCII and pixels. Use when a page needs a tactile background, a material look, a print/retro image treatment, or when the user names one of these textures.
---

# Visual textures

22 textures and image treatments, each generated in code (CSS gradients, SVG `feTurbulence` filters, canvas), so
there is nothing to download and it scales to any size. **Read only the file with the texture you need.**

| Texture | File |
|---|---|
| Felt, paper, speckled graphite, grass, water ripples, cloud sky, fluted glass | [references/surfaces.md](references/surfaces.md) |
| Grainy gradients, stippled gradients, thermal gradients, iridescent shapes, single-hue landscapes, blurred photos | [references/gradients.md](references/gradients.md) |
| Halftone, dithered images, pixel mosaics, ASCII and pixels, square-dot grids, blueprint grids, contour lines | [references/print-pixel.md](references/print-pixel.md) |
| Impressionist paintings, lens distortion | [references/painterly-lens.md](references/painterly-lens.md) |

## Rules for every texture

- **Texture supports content, it is not the content.** Text on a texture must still reach 4.5:1 contrast (3:1 for large
  text): measure against the lightest and darkest parts of the texture, not the average. Put a solid or semi-solid
  panel under body text if needed.
- **One texture family per page** (e.g. paper + grain, or blueprint + contour), applied consistently. Mixing felt,
  halftone and iridescent on one page looks random.
- **Subtle by default:** grain/noise opacity 0.04–0.15; strong textures only on hero areas or illustrations.
- **Performance:** SVG filters (`feTurbulence`, `feDisplacementMap`) are expensive on large or animated areas. Prefer:
  render the noise once into a small tile (SVG data URI or canvas → `toDataURL`) and repeat it as a background; do not
  animate filters on full-screen elements; `will-change` only while animating.
- **Animated textures** (ripples, clouds, shimmer) stop under `prefers-reduced-motion: reduce` and pause off-screen.
- **Decorative = hidden from assistive tech:** background layers via CSS or `aria-hidden="true"`; real images keep
  their `alt`.
- **Dark mode:** check each texture in both themes; noise that is subtle on white is often loud on black (lower opacity
  or switch blend mode `multiply` ↔ `screen`).
- **Not on everything:** forms, tables, code and long reading areas stay clean.
