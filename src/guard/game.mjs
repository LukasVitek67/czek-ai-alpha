// Nástroj game_start: hotový základ hry (gamebase.js) vedle index.html. Model píše pravidla, mapu a téma, ne smyčku, kolize a světlo.
// Proč: slabší model napíše celou hru na 3–5 kB – z toho je tmavý čtverec. Se základem stačí stejných pár kB na hru, která vypadá a zní.
import fs from 'node:fs';
import path from 'node:path';

const BASE = new URL('./gamebase.js', import.meta.url);
export const gameGuide = (view) => `How to use it (write the HTML file now, in one write call; do not rewrite or read game-base.js):
\`\`\`html
<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>NAME</title></head><body>
<script src="game-base.js"></script>
<script>
let keys, NEED = 3;
Game.start({
  title: 'NAME', intro: 'One or two sentences: where you are, what you must do, what hunts you.',
  view: '${view}',                       // first (first person) | top (from above) | side (platformer)
  colors: { wall: '#7a5a44', floor: '#3a322b', sky: '#121014', accent: '#f2a33c', fog: '#000000', player: '#d98a3d' },
  wallTexture: 'brick',                 // brick stone wood metal hedge plaster; floorTexture too
  dark: true,                           // false = daylight, no torch
  ambience: 'dark',                     // dark cave space calm none
  map: () => Game.maze(21, 15, { loops: 0.12, rooms: 3 }),  // new each game; or Game.arena(24, 16, 14); or rows of text: '#' wall, '.' floor, 'P' player, other letters via legend
  legend: { C: (g, x, y) => g.place('coin', { x, y }) },
  player: { speed: 2.7, run: 1.7, light: 5.5, hp: 1 },      // side view: speed 6, jump 11
  setup(g) { keys = 0;                  // runs before every game: reset your variables here
    g.place('key', { count: NEED, far: 6 });                // far = at least that many steps from the player, always reachable
    g.place('door', { far: 'max', size: 1 });
    g.enemy({ far: 12, speed: 1.9, sense: 7 });             // hunts through corridors when it sees or hears the player, otherwise roams
  },
  onTouch(g, t) {                       // player touched a thing
    if (t.type === 'key') { keys++; g.remove(t); g.sound.pick(); g.burst(t.x, t.y); g.say('…'); g.enemies[0].speed += 0.15; }
    if (t.type === 'door') { if (keys === NEED) g.win('…'); else { g.sound.locked(); g.say('…'); } }
  },
  onSpotted(g, e) { g.say('…', 1.5); },
  update(g, dt) {},                     // every frame: timers, batteries, events
  hud: (g) => ['Keys ' + keys + '/' + NEED],
  winText: '…', loseText: '…',
});
</script></body></html>
\`\`\`
- It already does: start, pause, win and loss screens, play again, WASD + arrows + mouse + touch, collisions, sprint, torch light, fog, shadows, enemy path finding, heartbeat when it is near, all sounds, resizing. Texts of the buttons follow \`<html lang>\`.
- Things and pictures: key door coin gem heart battery note lamp spike crate hero; enemies \`art: 'ghost' | 'skull' | 'spider' | 'stalker'\` (chosen by the title when left out). These are finished drawings and look better than a few quick shapes: keep them and set \`color\`. Only for something that is not in the list, your own picture: \`g.place('skull', { draw: (c, t, color, thing) => { … } })\` with canvas calls in a box from -0.5 to 0.5; same for \`g.enemy({ draw, color, eyes: '#f00' })\`. \`solid\` walls are only '#'.
- Also: \`g.map\` (rows of text, \`g.map[y][x] === '.'\` is free; you rarely need it, \`g.place\` finds free cells by itself), \`g.w\`, \`g.h\`, \`g.keys\` (up down left right run jump use fire), \`g.player\` (x y a hp light, stamina 0-1), \`g.time\`, \`g.enemies\`, \`g.things\`, \`g.count('key')\`, \`g.nearest()\` (distance of the closest enemy), \`g.sees(a, b)\`, \`g.hurt(1)\`, \`g.win(text)\`, \`g.lose(text)\`, \`g.say(text, s)\`, \`g.shake(0.5)\`, \`g.flash(color, 0.4)\`, \`g.burst(x, y, color)\`, \`g.shoot()\` with \`onFire(g) { g.shoot(); }\` and \`onKill(g, e)\`, \`onKey(g, 'use')\` (E), \`g.sound.*\`: pick step hurt win lose door locked growl heart jump shoot boom, \`g.sound.tone(hz, s, { to, type, vol })\`. Enemy \`ai\`: 'hunt', 'roam', 'patrol' or \`(g, e, dt) => [vx, vy]\`. \`draw(g, ctx, w, h)\` draws over the picture.
- Make it this game and not a sample: own names, story lines, colours and textures of the place, 2-3 mechanics of its own (a battery that runs out, a hiding place, notes that tell the story, a trap, a second kind of enemy, the enemy getting faster). Usually 80-200 lines.`;

export function gameTool(plug, ctx) {
  const z = plug.tool.schema;
  return plug.tool({
    description: 'Start a NEW browser game (maze, horror, escape, collecting, shooter from above, platformer, first person 3D): writes game-base.js with a finished engine - first-person, top and side view, light and shadows, collisions, random mazes, enemies that find their way, sound, touch, start/pause/win/lose screens - and returns a short guide. Then you write only the HTML file with the rules, map and theme. Call it once before writing code. Not for existing games, board or card games, quizzes, or when the user names another engine.',
    args: {
      view: z.enum(['first', 'top', 'side']).describe('first = first person 3D (best for horror, mazes, exploring), top = from above, side = platformer'),
      folder: z.string().optional().describe('Subfolder for the game; needed when the project folder already has other files in it'),
    },
    async execute(args, t) {
      const root = t?.directory || ctx?.directory || process.cwd(), dir = path.resolve(root, args.folder || '.'), rel = path.relative(root, dir);
      if (rel.startsWith('..') || path.isAbsolute(rel)) return 'folder must be inside the project.';
      fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, 'game-base.js'), code = fs.readFileSync(BASE, 'utf8');
      if (!fs.existsSync(f)) fs.writeFileSync(f, code, { flag: 'wx' });
      const view = ['first', 'top', 'side'].includes(args.view) ? args.view : 'top';
      return `Ready: ${rel ? rel.replace(/\\/g, '/') + '/' : ''}game-base.js. Write the HTML file into the same folder.\n\n${gameGuide(view)}`;
    },
  });
}

const ONE_FILE = /(?:do|v|jako|jeden|jednoho|jednom|single|one|an?)\s+(?:jeden |jednoho |jednom |single |one )?(?:html|soubor\w*|file)\b/i;
/** „do html souboru“: po úspěšné kontrole vloží základ přímo do stránky, ať je to opravdu jeden soubor. Vrací true, když něco změnil. */
export function inlineBase(file, userText = '') {
  try {
    if (!ONE_FILE.test(userText)) return false;
    const html = fs.readFileSync(file, 'utf8'), tag = /<script\s+src=["'](?:\.\/)?game-base\.js["']\s*>\s*<\/script>/i, base = path.join(path.dirname(file), 'game-base.js');
    if (!tag.test(html) || !fs.existsSync(base)) return false;
    const code = fs.readFileSync(base, 'utf8'); if (/<\/script/i.test(code)) return false;
    fs.writeFileSync(file, html.replace(tag, () => `<script>\n${code}</script>`));
    return true;
  } catch { return false; }
}
