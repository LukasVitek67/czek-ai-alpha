---
name: meng-3d-games
description: Library of 76 3D and browser-game recipes by Meng To: Three.js materials, water, sky, lighting, cameras, characters and rigs, game levels, combat, inventory, HUD, enemy AI, audio, mobile Three.js games and shipping web games. Use when the task matches one recipe; read only that recipe.
license: MIT
metadata:
  author: Meng To (MengTo/Skills), packaged by czek-ai
---

# Meng To 3D and game recipes (library)

76 recipes in `references/<category>/<name>/RECIPE.md`, with their reference notes and small scripts. **Open only the recipe the task needs.**

- Demos (HTML pages, preview images, videos, fonts) were left on GitHub to keep czek-ai small; links in the recipes point there (pinned commit). Open one only if you need to see the result.
- Some recipes generate images or video with paid services (image models, ElevenLabs, Aura Build). Without such a service, use the rest of the recipe and say what was skipped.
- Recipes written for Codex or Claude Design work the same here; ignore tool names that do not exist in OpenCode.
- Effects like glass, glow and gradients are what czek-ai otherwise avoids as "AI look": use those recipes when the user asks for that effect.

| recipe | what it is for |
|---|---|
| `3d/3d-cloth-material` | Build convincing woven cloth in Three.js, with a thread-level weave normal map, sheen and anisotropic highlights, folds that never stretch the texture |
| `3d/3d-construction-sequence` | Animate existing Three.js architecture or equipment assembling from a structural wireframe into finished solids. Use for a replayable 3D build, fabric |
| `3d/3d-falling-leaves` | Build recognizable falling leaves in world space using instanced geometry, independent tumble, coupled sideways drift, shared wind, scene occlusion, a |
| `3d/3d-feature-objects` | Build a responsive feature grid with individual lit 3D objects that turn on hover and ease back into their composed poses. Use for product instruments |
| `3d/3d-four-seasons` | Add coordinated spring, summer, fall, and winter states to a 3D scene, blending foliage, sunlight, sky, ground materials, snow, and particles without  |
| `3d/3d-harbour-water` | Build sheltered waterfronts in Three.js with depth-aware reflections of docks and signs, rain rings, boats that ride the swell, and wakes that follow  |
| `3d/3d-high-poly-models` | Create or integrate highly detailed 3D models with smooth silhouettes, shaped surfaces, believable bevels, and close-up geometry, then prepare suitabl |
| `3d/3d-high-resolution-textures` | Build sharp, physically coherent high-resolution materials for 3D rendering with appropriate PBR maps, texel density, UV direction, mipmaps, anisotrop |
| `3d/3d-kasumidera-ultra-realism` | Build or art-direct walkable Three.js environments in Kasumidera’s painterly ultra-realism style. Use for warm weathered architecture, layered mountai |
| `3d/3d-metal-material` | Build hyperrealistic PBR metal in Three.js: steel, brass, gold, copper and iron as true conductors (metalness 1, measured F0 tint, no albedo) with rou |
| `3d/3d-modular-buildings` | Model human-scale buildings for a real-time 3D environment. Use for believable streets, waterfront districts, modular facades, entrances and rooftops  |
| `3d/3d-orbit-inspect-demo` | Make a 3D object lean around on hover and open a full inspect view on click. Hover is a damped, bounded camera lean; click lifts the piece off its ben |
| `3d/3d-paper-material` | Build a paper sheet in Three.js that reads as paper up close — washi, cotton rag or kraft with baked fibre and tooth relief, laid and chain lines, a t |
| `3d/3d-retina-resolution` | Render a 3D canvas sharply on Retina and HiDPI displays, including explicit 200 percent resolution, synchronized renderer and post-processing sizes, c |
| `3d/3d-sky-background` | Create a camera-correct sky background for a 3D scene with a procedural atmosphere or panorama, horizon haze, aligned sunlight, and coherent environme |
| `3d/3d-sky-rays` | Add sun shafts and crepuscular rays to a Three.js or equivalent 3D scene, using scene occlusion, a projected sun position, controlled foreground spill |
| `3d/3d-survey-scan` | Add a replayable world-space survey pulse to an existing Three.js scene. Use for a cyan scanner that briefly traces mesh edges and passes over solid a |
| `3d/3d-ultra-realistic-water` | Build an ultra-realistic open ocean in Three.js with a deep-water Gerstner spectrum shaded per pixel from analytic derivatives, each wave faded at its |
| `3d/3d-underwater-god-rays` | Add volumetric underwater god rays to a Three.js scene, marching one drifting swell field along every view ray at half resolution so the light shafts  |
| `3d/3d-virtual-tour` | Build guided and interactive virtual tours through a 3D environment with authored camera paths, room and floor-plan navigation, orbit inspection, smoo |
| `3d/3d-wood-lighting-scorecard` | Light carved wood in a dark room in three.js, with procedural grain and pores, one warm key through a window, soft shadows that touch, light shafts, b |
| `3d/3d-wood-material` | Build convincing timber for Three.js as one procedural MeshPhysicalMaterial with growth rings, cathedral figure, pores, medullary rays, checks, tool m |
| `3d/animate-procedural-birds` | Build and animate a small bird in Three.js with a recognizable species silhouette, folding wings, independent head and tail motion, grounded toes and  |
| `3d/control-camera-lenses` | Add photographic focal length, sensor fit, subject tracking and depth-aware shallow focus to a Three.js scene. Use for lens selectors, dolly and zoom  |
| `3d/endless-riding-parallax` | Use for motorcycle rides and endless runners that need nearby ground to pass quickly while a distant castle or mountain range moves slowly. |
| `3d/forest-floor-specimen` | Model an animated 3D botanical study with fern fronds, folded pinnae, a moss cushion and grounded stones for a light editorial Journey section. |
| `3d/hover-particle-dissolve` | Make a hovered 3D surface break into grains around the actual pointer hit and reassemble when the pointer leaves. Use for interactive product models,  |
| `3d/interactive-topography` | Create thin elevation contours for a historical map and a raised relief view with interactive years, localized hover highlights and a press-triggered  |
| `3d/light-a-threejs-workspace` | Construct a procedural Three.js desk interior with textured furniture, a window and blinds, shadowed volumetric daylight, and coupled lighting presets |
| `3d/model-threejs-control-icons` | Model and light detailed Three.js icons for small interface controls. Use for miniature objects, physically based materials, and a reusable high-densi |
| `3d/perching-butterfly` | Animate a small 3D butterfly that banks in flight, approaches an actual plant surface, settles with hinged wings and takes off when disturbed. |
| `3d/relight-painted-surfaces` | Add pointer-driven lighting to a 2D painting, sprite, or holographic card using separate depth, normal, and roughness maps. Use for moving highlights  |
| `3d/ride-particles-and-clouds` | Use for forward motion through pollen, seeds or rain below moving 3D cloud layers. Tie the atmosphere to the terrain and the light. |
| `3d/rig-modular-characters` | Turn an existing character design into a modular, animated 3D character with separate face and hair, fitted armor, a Blender control rig, baked hair a |
| `3d/scroll-fisheye-dolly-zoom` | Use for a scroll or pinch camera that widens from a normal lens into a mild fisheye while the rider, vehicle or portrait stays framed. |
| `3d/woodland-chapter-cameras` | Stage a live Three.js valley with a creek, instanced trees and layered fog across a hero, story chapter and footer using distinct scroll-driven camera |
| `game-development/animate-3d-construction` | Animate the assembly of placeable structures and upgrades in a 3D game. Use for construction sequences, scaffolding, staged mesh reveals and time-laps |
| `game-development/author-game-foley` | Design and integrate short, synchronized gameplay sound effects for actions such as building, harvesting and mining. Use for cue briefs, recorded or s |
| `game-development/author-game-levels` | Author or revise readable, flat-world Three.js game levels. Use for movement and camera routes, collision and navigation, encounter zones, landmarks,  |
| `game-development/build-3d-character-selector` | Make an original 3D cast from identity and full-body references, prepare textured GLBs for the browser, and build a full-body character selection scre |
| `game-development/build-first-person-spellblade` | Build or repair first-person sword and spell controls in a Three.js game. Use for mouse look, camera-relative arms, a stable weapon grip, an off-hand  |
| `game-development/build-game-audio-feedback` | Design or implement responsive audio feedback for a Three.js or web game. Use for action sounds, combat layers, music states, spatial audio, mix prior |
| `game-development/build-game-camera-controls` | Implement or tune Three.js game cameras. Use for isometric framing, follow behavior, orbit/zoom limits, occlusion, lock-on, camera shake, touch camera |
| `game-development/build-game-changelog` | Design, implement, backfill, audit, and release in-game changelogs with contiguous versioning, deployment provenance, menu-state navigation, accessibl |
| `game-development/build-game-cooking` | Build a cooking system for a village builder, survival game or RPG. Use for campfires, hanging pots, ovens, recipes, ingredient costs, timed batches,  |
| `game-development/build-game-farming` | Build or improve farming in a village builder or life simulation game. Use for crop selection, vegetable plots, rice paddies, orchards, watering, seas |
| `game-development/build-game-fishing` | Build or improve fishing in a video game. Use for shore casting, believable bites, fish species, rod upgrades, catch journals, keep or release choices |
| `game-development/build-game-inventory` | Build or repair game inventory, loot, equipment, tooltips, drag-and-drop, persistence, and progression systems. Use for item schemas, pickup flows, st |
| `game-development/build-game-map-editor` | Build, extend, or audit production-linked browser map editors for Three.js and isometric games. Use when Codex needs to create a private director view |
| `game-development/build-game-monster-system` | Build, integrate, audit, or refactor rigged monsters for Three.js and web action games. Use for monster asset contracts, procedural or imported creatu |
| `game-development/build-hybrid-game-assets` | Plan, create, integrate, or audit a hybrid asset pipeline for a Three.js or web game. Use when choosing among imported meshes, procedural 3D geometry, |
| `game-development/build-isometric-arpg` | Build or extend a playable isometric action RPG in Three.js, React, or similar web technology. Use for game-loop architecture, camera and movement, zo |
| `game-development/build-lens-raindrops` | Add camera-space water drops, rain on glass and windshield beads that bend the live scene. Use for a rain-soaked driving camera, a wet intro lens, spe |
| `game-development/build-mobile-threejs-games` | Build, tune, or test a Three.js game for mobile web. Use for touch movement, action controls, target selection, touch inventory, safe areas, portrait/ |
| `game-development/build-point-cloud-scan` | Build animated 3D scans from actual mesh topology in Three.js or WebGL. Use for a city survey pulse, a staged construction reveal, or a character swap |
| `game-development/build-retrofuturistic-3d-worlds` | Build a realistic retrofuturistic Three.js district from code, from reference and road layout to period architecture, wet materials, lighting, cockpit |
| `game-development/build-rigged-game-assets` | Create, integrate, or audit production-ready rigged 3D characters and monsters with a main model, skeleton, animation library, sockets, collision cont |
| `game-development/build-threejs-enemy-systems` | Build or refactor reusable, data-driven enemy archetype and moveset systems for Three.js action games. Use for enemy content schemas, model and rig co |
| `game-development/build-ultra-realistic-game-interiors` | Build or refine photoreal, walkable first-person interiors in Three.js. Use for the worn cyberpunk look of Nocturne Hotel, for rooms that lose realism |
| `game-development/build-vesperfall-review-assets` | Build truthful Vesperfall asset-library review pairs from transparent PNG references and live Three.js, FBX, or img2threejs models. Use when adding a  |
| `game-development/build-wayfinder-hud` | Design and implement a responsive fantasy game HUD with a compass minimap, character portrait and vitals, equipped skill icons and a transparent game  |
| `game-development/character-turnaround-sheet` | Design an original game or web character and make the pictures a 3D model is built from - a written brief, a mood board made from words, a few concept |
| `game-development/create-game-vfx` | Create readable, performance-safe Three.js game visual effects. Use for attacks, impacts, damage feedback, status effects, spell trails, particles, sh |
| `game-development/design-action-combat` | Design, implement, tune, or test readable tactical action combat for web games. Use for attack timing, guard and dodge windows, hit contact, posture,  |
| `game-development/design-game-encounters` | Design, implement, tune, or test Three.js action-game encounters. Use for arena layout, enemy composition, spawn pacing, objectives, boss phases, rewa |
| `game-development/design-glass-game-hud` | Design translucent toolbars, anchored inspectors and upgrade menus over moving 3D gameplay. Use when controls need to feel like glass while labels, fo |
| `game-development/game-dev-character-model` | Create a realistic, AAA-looking 3D character model for a game or web scene, from a description or a reference video/image, as a textured, rigged GLB s |
| `game-development/image-to-3d-character` | Turn an approved character image into a consistent multiview reference, a textured Tripo master, and a grounded, rigged character with a verified idle |
| `game-development/image-to-rigged-character` | Turn a character's front (and back) view into a textured, rigged, animated 3D model that plays idle, walk and run in three.js. Covers choosing the rou |
| `game-development/model-procedural-3d-cars` | Model a playable fleet directly in Three.js from front, side and rear references. Fit body panels, wheel arches, glazing, lamps, cockpit and traffic d |
| `game-development/optimize-threejs-games` | Profile, diagnose, and improve Three.js or WebGL game performance without regressing gameplay. Use for frame-time drops, CPU/GPU pressure, draw calls, |
| `game-development/ship-web-games` | Package, deploy, and verify a playable Three.js or web game. Use for release builds, asset delivery, private/public deployment, production smoke tests |
| `game-development/site-3d-game-structures` | Build placeable houses, castles, walls and bridges for a 3D game. Use for a modular building kit, terrain fitting, upgrades or a structure whose visua |
| `game-development/test-playable-web-games` | Test a playable browser game end to end with deterministic fixtures and real browser evidence. Use for gameplay QA, regression testing, controls, acce |
| `game-development/texture-3d-game-landscapes` | Texture navigable 3D landscapes with grounded transitions between meadow, gravel, rock, water margins and snow. Use when terrain tiles repeat visibly, |
| `game-development/tune-enemy-ai` | Build, debug, balance, or test combat enemy AI for playable action games. Use for aggro, target selection, navigation, spacing, attack choices, telegr |
