---
name: design-styles
description: Library of 67 named visual styles (brutalism, bento, claymorphism, editorial, retro, riso, terracotta, neobrutalism, paper, …) as compact design systems with fonts, colour tokens, radius and spacing. Use when the user names a style or wants to pick one ("v brutalistním stylu", "make it bento", "suggest a style for my café site"). Read only the one reference file you need.
license: MIT
metadata:
  author: typeui.sh (bergside/awesome-design-skills), packaged by czek-ai
---

# Design styles (TypeUI library)

67 styles, each in `references/<slug>.md` (YAML tokens + short guide, ~1.6 kB). **Read only the file for the chosen style.**

## How to use

1. User named a style → open `references/<slug>.md`. No style named but they want one → pick 2–3 that fit the project from the table, say why in one line each, then use the chosen one.
2. Read the **czek-ai check** line at the top of the file first. It is measured, the tokens are not: if it says a colour pair fails, fix that pair (keep the hue, change lightness) before using it.
3. Load the fonts (Google Fonts / Fontshare link) and check the font has Czech letters (ěščřžýáíéůú) when the page is Czech; if not, use the closest match from `czek-fonts`.
4. Turn tokens into CSS custom properties first, then build components from them. Keep radius and spacing scale from the file.
5. 45 of 67 styles share the same white surface and #111827 text: there the style is carried by font, accent and layout. Add the mood yourself (background, texture, image treatment, layout rhythm) so it does not end up as a generic white page.
6. Styles like glassmorphism, gradient, neon or neumorphism are what czek-ai otherwise avoids as "AI look": use them **only when the user asked for that style by name**, and still pass contrast.

## Styles

| slug | what it is | main font |
|---|---|---|
| `agentic` | Conversational AI-first interface with minimal controls, clear outcomes, and delegated task flows for agentic  | Playfair Display |
| `ant` | Structured, enterprise-focused design system emphasizing clarity, consistency, and efficiency for data-dense w | Plus Jakarta Sans |
| `artistic` | High-contrast, expressive style with creative typography and bold color choices for visually striking interfac | Limelight |
| `basic` | Print-inspired visual language for books, magazines, and reports with editorial grids and expressive typograph | Oswald |
| `bento` | Modular grid layout with card-like blocks, clear hierarchy, soft spacing, and subtle visual contrast for organ | Inter |
| `bold` | Strong visual presence with heavyweight typography, high-contrast colors, and commanding layouts. | Archivo Black |
| `brutalism` | Raw, anti-design aesthetic inspired by concrete architecture with unadorned elements, jarring layouts, and fun | Darker Grotesque |
| `cafe` | Cozy cafe-inspired interface with warm tones, soft typography, and clean layouts for a relaxed browsing experi | Poppins |
| `claude` | "A research-journal aesthetic printed on warm stone — authoritative, editorial, almost achromatic. Pages live  | Anthropic Sans |
| `claymorphism` | Soft, rounded 3D-like shapes mimicking malleable clay with playful, puffy elements and colorful surfaces. | Poppins |
| `clean` | Simplicity-focused design with ample whitespace, legible typography, and a limited color palette to reduce vis | Poppins |
| `codex` | "A radically minimal, blank-canvas interface built as a pure edge-to-edge surface, with almost no color and ty | Open Sans |
| `colorful` | Vibrant, high-contrast palettes and gradients for engaging, memorable, and modern user experiences. | Inter |
| `contemporary` | Current-era minimalist design with bento grids, dark mode support, and high-performance accessible layouts. | Jost |
| `corporate` | Professional, brand-aligned design with structured grids, minimalist layouts, and consistent enterprise patter | Poppins |
| `cosmic` | Futuristic sci-fi aesthetic with dark themes, vibrant neon accents, and immersive spatial elements. | Audiowide |
| `creative` | Playful, character-driven design with expressive typography and bold graphics for landing pages and creative p | Bangers |
| `dithered` | Dot-pattern rendering technique that simulates shades with a limited palette for nostalgic, retro, high-contra | Space Grotesk |
| `doodle` | Hand-drawn, sketch-like style with doodles, handwritten fonts, and imperfect lines for a playful, informal fee | Delius Swash Caps |
| `dramatic` | High-contrast, theatrical design with bold layouts, immersive visuals, and unconventional compositions that co | Outfit |
| `editorial` | Magazine-inspired editorial layout with refined serif typography, structured grids, and elegant reading experi | Gelasio |
| `enterprise` | Dark-themed cloud-platform aesthetic with modular grids, glass-like panels, and strong data hierarchy for prod | IBM Plex Sans |
| `expressive` | Vibrant, personality-driven design with bold colors, playful graphics, and dynamic layouts that balance creati | IBM Plex Mono |
| `fantasy` | Game-inspired fantasy aesthetic with bold, premium visuals, rich color palettes, and immersive thematic elemen | New Rocker |
| `fiction` | "A playful, energetic, cartoonesque interface inspired by friendly children's-book illustrations — warm cream  | Cossette Texte |
| `flat` | Two-dimensional minimalist style with vibrant colors, clean typography, and no 3D effects for fast, user-frien | Inter |
| `friendly` | Approachable, intuitive design with rounded elements, ample whitespace, and soft pastel color palettes. | Noto Serif Display |
| `futuristic` | Forward-looking design with tech-inspired typography, modern layouts, and a sleek, innovation-driven aesthetic | Audiowide |
| `geometric` | Geometric, structured design with clean typography, neutral colors, precise shapes, and intuitive layouts that | Inter |
| `glassmorphism` | Frosted glass effect with translucent layers, subtle blur, and luminous borders for depth and modern elegance. | Plus Jakarta Sans |
| `gradient` | Smooth color transitions and gradient-rich surfaces for modern, playful interfaces with visual depth. | Space Grotesk |
| `immersive` | "An immersive, interactive, exhibit-style interface that blends storytelling, animation, and gamified elements | Oswald |
| `impeccable` | "A modern, graphic, editorial-poster aesthetic — warm and confident — built on alternating cream and burnt ora | Chakra Petch |
| `levels` | Conversion-focused design that removes friction and guides users toward action through clarity, trust, and spe | Inter |
| `lingo` | Playful, minimal design with bright colors, rounded shapes, tactile 3D borders, and friendly illustrations for | Nunito |
| `material` | Google's Material Design with layered surfaces, dynamic theming, built-in motion, and responsive cross-platfor | Roboto |
| `matrix` | "A cyber-slick, dark-only Matrix-inspired interface defined by minimalist fashion, high-tech digital elements" | Space Mono |
| `minimal` | Stripped-back design emphasizing whitespace, clean typography, and restrained color for maximum clarity and fo | Inter |
| `modern` | Contemporary editorial style with serif typography, minimal palettes, and clean layouts for polished digital p | IBM Plex Serif |
| `mono` | Monospace-driven, matrix-inspired design with high-contrast elements, compact density, and a hacker-chic aesth | Space Mono |
| `neobrutalism` | Modern take on brutalism with bold borders, vivid accent colors, and raw, high-contrast layouts on warm surfac | Inter |
| `neon` | Electric neon glow effects with high-contrast color pairings for bold, attention-grabbing interfaces. | STIX Two Text |
| `neumorphism` | Soft, extruded UI elements with inner and outer shadows on monochromatic surfaces for a tactile, embedded look | Space Mono |
| `pacman` | Retro arcade-inspired design with pixel fonts, dotted borders, playful high-contrast colors, and 8-bit game ae | Press Start 2P |
| `paper` | Paper-textured, print-inspired design with minimal colors, clean serif/sans typography, and tactile surface qu | Montserrat |
| `perspective` | Spatial depth design with isometric views, vanishing points, and layered elements that guide attention through | Oswald |
| `power` | High-end dark aesthetic with bold headings, monochromatic palette, and premium feel for premium brand experien | Oswald |
| `premium` | Apple-inspired premium aesthetic with precise spacing, modern typography, and a refined, polished visual langu | Inter |
| `professional` | Polished, business-ready design with modern typography, structured layouts, and a trustworthy visual identity. | Poppins |
| `pulse` | Dynamic, vibrant style with thick borders, geometric shapes, high-contrast colors, and expressive typography c | Limelight |
| `refined` | Carefully curated, modern minimal style with elegant serif typography and understated, sophisticated palettes. | Playfair Display |
| `retro` | Throwback design with vintage-inspired typography, high-contrast retro palettes, and nostalgic visual elements | Macondo |
| `riso` | "A playful, joyful, two-color risograph print aesthetic built on a single warm off-white paper surface running | Space Grotesk |
| `roku` | App dashboard with purple-themed aesthetic, top-bar navigation, card-based layouts, and developer-first workfl | Inter |
| `sega` | "A playful, arcade-inspired interface for games — built on the VT323 pixel typeface, hard-edged 0px corners, c | VT323 |
| `shadcn` | Shadcn/ui-inspired design with minimal, clean components, monochrome palette, and utility-first patterns. | Geist |
| `sketch` | "A friendly, hand-drawn sketch interface inspired by pencil illustrations on warm cream paper. Soft teal brand | Delicious Handrawn |
| `skeumorphism` | Real-world mimicry with textured surfaces, 3D effects, and familiar physical metaphors for intuitive digital i | Germania One |
| `sleek` | Modern minimalist aesthetic with clean lines, intentional color palette, subtle interactions, and consistent s | Inter |
| `spacious` | Generous whitespace, consistent padding, and grid-based layouts for clean, readable, and breathing interfaces. | Montserrat |
| `square` | Graceful, refined aesthetic with delicate typography, minimal palettes, and polished layouts that exude sophis | Google Sans |
| `stitch` | Clean, high-contrast enterprise design for data-driven workflows with intuitive drag-and-drop patterns and str | Oswald |
| `storytelling` | Narrative-driven design using visuals, copy, and interaction to guide users through engaging, emotionally reso | Abril Fatface |
| `terracotta` | "A sun-baked, clay-toned editorial interface built on warm cream surfaces, ink-brown headlines set in a displa | DM Serif Display |
| `tetris` | Classic block-game inspired design with playful colors, bold display fonts, and compact, high-energy layouts. | Bangers |
| `vibrant` | Lively, colorful design with bold playful typography, warm accents, and dynamic visual energy. | Fascinate |
| `vintage` | 1950s-1990s nostalgia with skeuomorphic touches, grainy textures, retro color palettes, and pixel-style typogr | Silkscreen |
