---
name: meng-web
description: Library of 122 web and UI recipes by Meng To (Aura Build): landing pages, image-to-code, no-AI-slop audit, GSAP/Lenis scroll storytelling, WebGL/Three.js backgrounds, shaders, cursor trails, glass, dither, marquees, pricing pages and named page styles. Use when the task matches one recipe; read only that recipe.
license: MIT
metadata:
  author: Meng To (MengTo/Skills), packaged by czek-ai
---

# Meng To web recipes (library)

122 recipes in `references/<category>/<name>/RECIPE.md`, with their reference notes and small scripts. **Open only the recipe the task needs.**

- Demos (HTML pages, preview images, videos, fonts) were left on GitHub to keep czek-ai small; links in the recipes point there (pinned commit). Open one only if you need to see the result.
- Some recipes generate images or video with paid services (image models, ElevenLabs, Aura Build). Without such a service, use the rest of the recipe and say what was skipped.
- Recipes written for Codex or Claude Design work the same here; ignore tool names that do not exist in OpenCode.
- Effects like glass, glow and gradients are what czek-ai otherwise avoids as "AI look": use those recipes when the user asks for that effect.

| recipe | what it is for |
|---|---|
| `ui/audit-ai-design-slop` | Audit websites, apps, screenshots, mockups, and design code for harmful AI-design clichés, generic generated defaults, and established UI defects. Use |
| `ui/design-first-ui-prompting` | Use when you need design-first, spec-driven, skimmable prompts for UI generation. Covers prompt structure, constraints, variations, typography/spacing |
| `ui/moss-glass-controls` | Build Sylva-style dark glass action pills and woodland cards with an inset rim, pale icon well and a gradient that travels around the edge on hover. |
| `ui/no-ai-design-slop` | Prevent and remove generic AI-generated design defaults, incoherent visual choices, and established UI defects while creating, revising, or reviewing  |
| `ui/refract-liquid-glass` | Build sharp, draggable liquid-glass panels that bend a live backdrop through a rounded glass lip. Use for scene-aware refraction, responsive rim refle |
| `ui/segmented-field-menu` | Create an inset upper-right navigation dock with compact icon-and-label segments, a pale selected segment and a matching footer dock for an editorial  |
| `ui/shade-glass-button-press` | Add fingertip-local press deformation and a refractive release wave to a glass button. Use for taps, held presses, rim shimmer, and synchronized icon  |
| `web-design/add-mouse-driven-orbit` | Add restrained mouse-driven orbit and parallax depth to a Three.js hero by damping one pointer target and splitting it across camera translation, look |
| `web-design/add-shader-cursor-trail` | Add the Shaders WebGPU mouse effect used for the Tidal Commons hero: a white twinkling halftone cursor trail driven by ChromaFlow, masked through a Do |
| `web-design/agency-grid-layout-minimal` | Create a minimal agency design system with a disciplined editorial grid, oversized typography, quiet uppercase utility labels, restrained image blocks |
| `web-design/align-diagonal-guides` | Align vertical guide lines to responsive content edges. Join them with mirrored SVG diagonals, precisely centered outline squares and unobtrusive line |
| `web-design/ambient-section-particles` | Add a restrained particle atmosphere inside one section with configurable shapes, density, gravity, wind, sway, rotation, recycling or settling, point |
| `web-design/animate-ink-landscapes` | Reveal a landscape drawing in irregular brush passes on scroll, then settle into the finished wash. Use for illustrated hero and footer backgrounds. |
| `web-design/animation-on-scroll` | Create an on-scroll animation trigger using IntersectionObserver with Tailwind-friendly animation classes and keyframes. Use when asked for scroll-rev |
| `web-design/animation-systems` | Use when designing or implementing product-grade web motion like Stripe, Linear, Apple, and Vercel. Covers motion principles, easing/duration defaults |
| `web-design/atmosphere-background` | Create a dark atmospheric background with drifting vertical light folds, screen-blended glow, and a concentrated luminous corner or lower-edge bloom. |
| `web-design/background-grid-webgl` | Create a perspective WebGL background grid with fading lines, subtle particle haze, slow forward drift, and gentle camera parallax. |
| `web-design/beam-glow-states` | Create React loading, processing, selected, current, focus, and pressed states with the border-beam package's animated edge glow. Use when a card, but |
| `web-design/beautiful-shadows` | Apply exact Tailwind arbitrary shadow utilities for polished, layered neutral elevation. Use when compact cards, controls, panels, popovers, hero medi |
| `web-design/blue-cloudy-clean-modern` | Create a clean modern design system with a luminous blue sky atmosphere, soft drifting cloud light, minimal white framing, and serene premium typograp |
| `web-design/blue-laser-clean-glass-layout` | Create a clean dark glass layout system with a thin blue laser atmosphere, frosted premium shells, and polished dashboard structure. |
| `web-design/book-serif-index` | Create an archival book-reader design system with serif-led pages, mono index navigation, aged paper surfaces, margin notes, and a premium catalog fra |
| `web-design/bright-green-tech-system-webgl` | Create a bright-green technical design system with structured split layouts, hard-framed dark surfaces, mono utility labels, and a prominent WebGL vis |
| `web-design/build-awwwards-quality-sites` | Art-direct and implement distinctive, motion-rich marketing, editorial, portfolio, and landing websites with original reference-inspired imagery, stan |
| `web-design/build-interactive-particle-trail` | Build a cursor or touch particle interaction that emits by distance along the traveled segment into a recycled GPU point pool, with optional keyboard- |
| `web-design/build-threejs-scroll-worlds` | Build rich, scroll-controlled real-time Three.js experiences as one persistent 3D world whose camera, lighting, atmosphere, materials, objects, DOM st |
| `web-design/build-wireframe-scan-reveal` | Reveal Three.js geometry with an expanding world-space scan whose wire cage leads the solid surface, then burns away. Use for wireframe scanning, radi |
| `web-design/cinematic-gsap-lenis-motion-system` | Create premium cinematic web motion systems with GSAP, ScrollTrigger, and Lenis. Use for luxury editorial websites, creative studio portfolios, Awwwar |
| `web-design/cinematic-scroll-storytelling` | Create cinematic scroll-driven landing pages with Lenis smooth scrolling, GSAP ScrollTrigger, scroll-linked progression, staggered text reveals, stick |
| `web-design/clean-minimal-beige-light-mode` | Create a clean minimal beige light-mode design system with warm neutral shells, quiet process grids, restrained accent color, and elegant low-contrast |
| `web-design/cobejs` | Use when adding a lightweight interactive globe with cobe (canvas setup, markers, interaction, performance, integration with React/Next.js). |
| `web-design/company-logos` | Use Iconify Simple Icons logos (64x64) instead of text logos. |
| `web-design/compose-a-woodland-landing-page` | Compose a Sylva-style botanical landing page as a six-chapter field guide, alternating light editorial spreads, dark participation cards and live wood |
| `web-design/container-lines` | Add vertical container-size guide lines with mini corner squares for precise, structured web layouts. Use when asked for container lines, measured lay |
| `web-design/corner-diagonals` | Apply diagonal-cut corners and chamfered edges to buttons, cards, panels, and container shells. Use when a design needs precise geometric framing, sci |
| `web-design/corner-lasers` | Create a corner-anchored laser composition with thin beams, a bright emitter node, bloom, and atmospheric glow or fog. |
| `web-design/create-photo-grid-ripples` | Give a flat photograph a 3D appearance using a depth-warped triangular grid, hover highlights and a click or tap that scatters dots and refracts the p |
| `web-design/css-alpha-masking` | Apply CSS alpha masking with linear-gradient for horizontal or vertical edge fades (mask-image and -webkit-mask-image). Use when asked for alpha masks |
| `web-design/css-border-gradient` | Apply subtle gradient-border treatments for premium web surfaces. Use when cards, pricing panels, nav bars, modals, buttons, or hero surfaces need a r |
| `web-design/dark-blue-contrasting-clean` | Create a dark-blue clean design system with strong contrast, cobalt gradient feature blocks, crisp framed structure, and restrained premium glow. |
| `web-design/dark-glass-clean-layout` | Create a dark glass layout system with frosted premium shells, clean multi-column workspace structure, floating data cards, and restrained atmospheric |
| `web-design/design-neoclassical-pages` | Translate painted and engraved references into responsive neoclassical landing pages with paper surfaces, editorial type and working HTML controls. |
| `web-design/dither-ascii-ink-hover` | Reveal warm dither dots and ASCII marks beneath the pointer on an illustration using intersecting CSS masks. Use for a printed, holographic inspection |
| `web-design/dither-background` | Create a dark monochrome procedural background with enlarged square pixels and visible Bayer-style ordered dithering. Use when a page needs an atmosph |
| `web-design/dither-laser-dark-mode` | Create a dark premium design system that combines near-black surfaces, subtle ordered-dither texture, and a thin accent-colored laser atmosphere. |
| `web-design/documentary-brutalist-agency` | Create or redesign creative agency, production studio, architecture, culture, and portfolio websites with billboard typography, hard black-and-white c |
| `web-design/editorial-portfolio-chapters` | Create or redesign creative-studio, agency, photographer, artist, and portfolio websites where project work leads the story. Use for dark editorial sh |
| `web-design/editorial-service-booking` | Create or redesign appointment-based service websites for salons, barbers, spas, wellness studios, clinics, and hospitality brands. Use for warm edito |
| `web-design/editorial-tech` | Blend editorial magazine composition with precision product-tech detailing using asymmetrical grids, cinematic media bands, mono utility labels, and r |
| `web-design/falling-leaves` | Build falling leaves that read as leaves, with each one tumbling on its own axis so it presents a face, thins to an edge, and opens out again, and wit |
| `web-design/fire-paper-loader` | Build a burning-paper ring loader whose GLSL flame is drawn by a Worker on an OffscreenCanvas started from the head, so a main thread blocked by the p |
| `web-design/framed-grid-layout` | Create minimal framed grid layouts with thin visible boundary lines, L-shaped corner brackets, subtle diagonal line texture, and strict section alignm |
| `web-design/framed-tech-dark-border-gradient` | Create a framed dark technical design system with border-gradient shells, asymmetrical grid panels, mono utility labeling, and restrained monochrome a |
| `web-design/funky-purple-container-tech` | Create a dark container-led technical design system with fuchsia-purple accents, layered rounded shells, crisp frame lines, and playful futuristic foc |
| `web-design/generate-ledger-logo-register` | Generate a family of original fictional wordmarks on a Seedream contact sheet, extract transparent assets, and present them as a partner or studio log |
| `web-design/glass-dark-mode-clock` | Create a dark glass design system with frosted shells, soft beam grids, circular clock-like calibration dials, and precise sci-fi instrument framing. |
| `web-design/glass-dark-ui` | Build dark-mode glassmorphism interfaces with readable contrast, frosted surfaces, and gradient borders using a pseudo-element mask. Use when asked fo |
| `web-design/globe-gl` | Use when implementing globe.gl (Globe.GL) for 3D globe data visualization with WebGL/ThreeJS, including setup, data layers (points, arcs, polygons, la |
| `web-design/globe-particles` | Create a globe-like 3D particle visualization with a dense luminous spherical core and thinner orbital ring or flattened disc. Use when a design needs |
| `web-design/gooey-blob-system` | Create a gooey blob system using SVG filters where multiple shapes merge into a single fluid form. Use overlapping circles combined with a Gaussian bl |
| `web-design/gradient-border-flashlight` | Add a pointer-driven flashlight across card groups that lights both the surface and the nearest segment of each gradient border, including adjacent ca |
| `web-design/gsap` | Use when you need to add or debug professional web animations with GSAP (timelines, ScrollTrigger, stagger, transforms) in HTML/CSS/JS/React. Includes |
| `web-design/gsap-scrolltrigger-storytelling` | Build cinematic sticky product storytelling with GSAP ScrollTrigger, progressive UI reveals, scroll-synced animation, smooth interpolation, and immers |
| `web-design/high-contrast-skeuomorphic-clean` | Create a high-contrast clean skeuomorphic design system with molded dark surfaces, crisp light separation, tactile inset depth, and restrained signal  |
| `web-design/horizontal-scroll-scenes` | Build scene-by-scene chapters that advance left to right on one fixed stage while the user scrolls vertically, with native scroll as the only input. O |
| `web-design/html-demo` | Show an app working on a web page by drawing it live in HTML instead of recording it. A Mac-style window plays the app step by step, and every frame i |
| `web-design/image-first-grid-layout` | Create an image-led grid design system with full-bleed photography, structural guide lines, anchored content blocks, and restrained technical overlays |
| `web-design/image-to-code` | Elite website image-to-code skill for Codex. For visually important web tasks, it must first generate the design image(s) itself, deeply analyze them, |
| `web-design/landing-page` | Use when designing or rewriting a high-converting landing page (single-offer page) for SaaS/apps/services. Covers structure, layout patterns, conversi |
| `web-design/light-mode-paper-technical` | Create a light-mode technical design system with warm paper surfaces, dark outer framing, subtle diagonal texture, precise bracketed geometry, and res |
| `web-design/light-threejs-backgrounds` | Build a real Three.js background with directional light, atmospheric depth and restrained pointer parallax while keeping live foreground headings and  |
| `web-design/liquid-metal-border` | Add and tune animated liquid-metal WebGL borders with the React `metal-fx` package. Use when buttons, icon controls, chips, tabs, cards, or selected s |
| `web-design/marquee-loop` | Apply seamless infinite marquee loops using duplicated items. |
| `web-design/masked-reveal` | Create masked staggered word reveals on scroll with GSAP ScrollTrigger. Use when headings, hero copy, section titles, or editorial text should reveal  |
| `web-design/matterjs` | Use when implementing 2D physics interactions with Matter.js, including Engine/World setup, Render/Runner configuration, adding bodies and constraints |
| `web-design/mesh-gradient-dark-blue-clean` | Create a futuristic, premium, clean dark-blue mesh-gradient design system across background rendering, hero shell, navigation, floating nodes, framed  |
| `web-design/neoclassical-ledger-ui` | Design parchment editorial interfaces with neoclassical object paintings, ledger typography and printed rules. Use for art-directed portfolios, financ |
| `web-design/nested-container-clean-agency` | Create a clean agency design system built from nested containers, with an outer editorial shell, inset dark feature blocks, rounded premium cards, and |
| `web-design/nested-container-frames` | Create a container-in-container layout system using nested frames. Use an outer centered container with visible vertical boundary lines and corner mar |
| `web-design/number-details` | Add decorative 01, 02, 03 numeric detail markers. |
| `web-design/operational-enterprise-ai` | Create or redesign enterprise AI, automation, security, and operations product pages that explain system boundaries, approvals, auditability, exceptio |
| `web-design/orange-clean-paper-saas` | Create a clean paper-toned SaaS design system with warm neutrals, orange accent signals, rounded premium forms, and polished product illustration surf |
| `web-design/paint-ink-on-scroll` | Animate a transparent background drawing as it first enters the viewport. Use a subject-specific brush path, irregular bristles and wet-to-dry ink for |
| `web-design/painted-product-showcase` | Build interactive HTML product demos over expansive painted landscapes, with translucent neutral panels, sample data, and stateful charts, invoices or |
| `web-design/paper-cinder-transition` | Change between pages, chapters or scenes with a paper-burn transition, a ragged ember line that sweeps across the frame, chars the old page ahead of i |
| `web-design/pointer-trail-emitter` | Build a cursor trail whose spacing stays constant at any hand speed, by emitting motes per unit of distance travelled rather than on a timer, so a fli |
| `web-design/pollen-pointer-trail` | Emit a sparse, distance-spaced trail of airborne pollen from the pointer over a woodland scene, with depth drift, short lives and bounded particles. |
| `web-design/pricing-page` | Use when designing or rewriting a high-converting SaaS pricing page (structure, plan design, copywriting, SEO/AEO, FAQs, layout patterns, experiments) |
| `web-design/product-proof-saas` | Create or redesign SaaS and AI product landing pages where a real workflow, interface, or deterministic demo is the central proof. Use for pale atmosp |
| `web-design/progressive-blur` | Create a layered CSS progressive blur (top or bottom) using multiple backdrop-filter masks for depth and softness. Use when asked for “progressive blu |
| `web-design/project-scan-ui` | Animate a laser-like optical scan from a Three.js subject into a glass UI, with a shared reveal edge, directional motion blur, timed words and rules,  |
| `web-design/rain-on-controls` | Make rain visibly hit buttons, pills and navigation, gather on curved edges and release as moving drops. Use for contact with UI geometry, including o |
| `web-design/refract-rain-glass` | Build liquid glass buttons and panels over a moving scene with wet edges, chromatic refraction, press response and legible HTML labels. Use when the g |
| `web-design/relight-windblown-portraits` | Create a portrait with Seedream 5.5, isolate a true transparent PNG, relight it on pointer movement and animate windblown strands with anchored roots. |
| `web-design/render-depth-snow` | Build small, windblown Three.js snow with optical depth, irregular translucent ice, bokeh and shutter trails. Use for snowfall that looks flat, oversi |
| `web-design/reveal-hover-effect` | Build cursor-following spotlight reveals that expose a second aligned image through a soft radial mask. Use for hover-to-color, before-and-after, x-ra |
| `web-design/reveal-ink-on-hover` | Build a local ink-proof reveal under the pointer on a painting or transparent cutout, with aligned artwork, soft brush edges, touch interaction and a  |
| `web-design/scroll-mesh-survey` | Scrub a narrow topology scan across a visible 3D object and its companion editorial figures. Use when a scroll gesture should disclose surface structu |
| `web-design/scroll-progress-timeline` | Turn any ordered process into a data-driven vertical or horizontal scroll story with a base line, progress fill, active step states, responsive collap |
| `web-design/scroll-scrubbed-object-handoff` | Choreograph a reversible scroll handoff between layered illustrations, transforming a held object into multiple moving pieces that land in a second sc |
| `web-design/scroll-scrubbed-visual-sequence` | Build reversible scroll-controlled visual transformations with a pinned or sticky stage, normalized progress, and video, image-sequence, canvas, SVG,  |
| `web-design/scroll-scrubbed-word-reveal` | Reveal marked-up text word by word as scroll progress advances, while preserving semantic inline links, emphasis, responsive line wrapping, and reduce |
| `web-design/scroll-world-storytelling` | Turn an article, case study, brand narrative, product journey, or long-form story into a cinematic scroll-driven landing page using one of three rende |
| `web-design/shaders-cursor-ripples` | Add cursor-following fluid WebGPU distortion over an existing image with the Shaders library's ImageTexture and CursorRipples components. Use when a h |
| `web-design/skeuomorphic-ui` | Create skeuomorphic web UI surfaces with layered gradients, stacked inner and outer shadows, reflective gradient borders, micro texture, and embossed  |
| `web-design/solar-duotone-bold` | Use Iconify Solar Duotone Bold icon style. |
| `web-design/split-layout-technical` | Create a technical split-screen design system with dual panels, fine frame lines, mono metadata, quiet editorial typography, and premium inset surface |
| `web-design/staggered-word-reveal` | Create subtle editorial word-by-word text reveal animations where each word fades and rises into place once it enters the viewport. Use for premium po |
| `web-design/sylva-field-guide-layout` | Lay out a botanical editorial UI with continuous vertical rules, sparse diagonal guides, large lightweight typography and aligned chapter labels and s |
| `web-design/tailwindcss` | Use when designing/implementing UI with Tailwind CSS (layout, typography, responsive, theming, component patterns). Includes quick recipes and convent |
| `web-design/tech-green-dark-mode-modern` | Create a modern dark-mode technical design system with matte-black surfaces, emerald signal accents, mono system labeling, framed dashboard cards, and |
| `web-design/technical-wireframe-info-layout` | Create a monochrome technical wireframe design system with exploded 3D structure, connector annotations, sparse information labels, and precise dark d |
| `web-design/thinking-orbs` | Add accessible animated AI loading and agent-status indicators with the React thinking-orbs library. Use when a chat, copilot, voice, search, generati |
| `web-design/threejs` | Use when building or debugging interactive 3D scenes on the web with Three.js (scene/camera/renderer, lights/materials, GLTF loading, controls, perfor |
| `web-design/threejs-landscape` | Build a live Three.js landscape that stays quiet behind a subject — a noise heightfield on a polar grid so resolution follows the lens, ground coloure |
| `web-design/threejs-towers` | Generate architecture procedurally in Three.js and film it assembling — a small geometry vocabulary that builds pagodas, castles, domes and spires fro |
| `web-design/threejs-weather` | Put weather into a Three.js scene that reads as weather — rain anchored inside the frustum, a storm that is the rain leaned on rather than a second sy |
| `web-design/unicorn-studio` | Use when embedding and customizing Unicorn Studio interactive animations on the web (embed, responsive sizing, performance, layering with UI, fallback |
| `web-design/vantajs` | Use when adding animated WebGL background effects with Vanta.js (setup, parameters, resizing, performance, integration in React/Next.js). |
| `web-design/webgl-3d-object` | Create a real 3D WebGL object with geometric mesh depth, physically based material, directional and ambient lighting, perspective camera, subtle rotat |
| `web-design/webgl-landing-steering` | Use when creating or refining WebGL-heavy landing pages and you need to steer toward a specific visual outcome (premium, technical, playful, cinematic |
| `web-design/webgl-laser` | Create a fixed full-screen WebGL laser background effect with a thin white-hot vertical core, restrained brand-colored halo, and soft smoky fog around |
