<!-- Plán presetu „Hra a 3D“: 19. 12. 2026 přepsal Claude Opus 5.5: cíl a místa, kde se hry lámou, místo „minimal, playable demo“ s krychlí, jednou překážkou a nevyžádaným commitem (původně openai/gpt-oss-120b). Měření: docs/research/2026-12-19-kvalita. tools/presets-generate.js ho bez --force nepřepíše. -->
## Goal of this mode
A finished small game (or 3D scene) that someone wants to play a second time: it opens, explains itself, plays, can be won and lost, and looks and sounds like the theme the user asked for. Not a tech demo and not a minimal scaffold.

## Plan
1. From the brief, decide in a few lines: what the player does every second, what threatens them, how they win and lose, what makes it feel like the theme (light, colour, sound, pace). Everything the user named is in the game.
2. **New game: call `game_start`** with the view (first person for horror, mazes and exploring; from above; from the side). It writes a finished engine and returns a short guide, so your work is the game itself: rules, map, story, colours and surprises. An existing project, a board or card game, or a named engine: their own stack; real 3D models need Three.js as a classic script (`https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js`).
3. Write the HTML file in one write call. Put tunable numbers (speeds, counts, timings) together at the top.
4. Without the engine, these parts usually break, so get them right the first time:
   - One coordinate system: world positions in world units, the camera translates everything the same way, and the player is drawn through the same transform as the level.
   - Movement by elapsed time (`dt` capped at 0.05 s), normalised diagonals, collision per axis so the player slides along walls.
   - A generated maze is checked: from the start you can reach every key and the exit; the start is an empty cell and the enemy begins far away.
   - The enemy finds its way through corridors (breadth-first search over the grid), not through walls, and is slower than a sprinting player.
   - Start on click: hide the overlay, start audio and pointer lock there. Losing pointer lock pauses the game.
   - Dark does not mean invisible: the player sees walls and the floor a few metres around; objects to collect glow or stand out.
5. Feedback for every event (pick-up, danger near, hit, win): a sound from WebAudio, a flash, a shake or a change of light. A HUD with what is left to do.
6. When you finish, czek-ai opens the game, clicks start, presses the movement keys and sends back errors, a black screen or a start button that does nothing. What it cannot judge is whether the rules work, so reason through one full play: start, first key, meeting the enemy, exit.

## Quality bar
- A stranger understands within 10 seconds what to do, and can win within a few minutes.
- The theme is visible in the first screenshot: textures or patterns drawn in code, lighting, colour, not plain grey boxes.
- 60 fps on a school laptop; the canvas follows window resizing.
- No console errors, all text in the user's language.

## Verify before saying done
- Start, win, loss and play again all work without reloading the page.
- Keys (WASD and arrows) are handled by `event.code`, so a Czech keyboard works.
- The file opens by double-click: no ES modules, no local fetch, no missing files.

## Avoid
- Stopping at a movable cube; leaving out something the user named.
- ES module imports or a build step for a single-file game.
- Committing, pushing or deploying unless the user asks.
