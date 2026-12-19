// game_start (src/guard/game.mjs + gamebase.js): ukázka z návodu se ve všech pohledech spustí, jde v ní chodit, vyhrát i prohrát a hrát znovu; vložení do jednoho souboru; instalace guardu základ opravdu kopíruje.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { gameTool, gameGuide, inlineBase } from '../src/guard/game.mjs'; import { openBrowser, findBrowser } from '../src/guard/cdp.mjs';
const q = () => ({ describe: q, optional: q }), plug = { tool: Object.assign((x) => x, { schema: { string: q, enum: q } }) }, d = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-game-'));
let b;
try {
  assert.match(fs.readFileSync(new URL('../src/opencode.js', import.meta.url), 'utf8'), /\^gamebase\\\.js\$/, 'instalace guardu kopíruje gamebase.js');
  const t = gameTool(plug, { directory: d }); assert.match(await t.execute({ view: 'first' }), /Ready: game-base\.js/); assert.match(await t.execute({ view: 'top', folder: '../x' }), /inside the project/);
  fs.writeFileSync(path.join(d, 'game-base.js'), fs.readFileSync(path.join(d, 'game-base.js'), 'utf8') + '// moje\n'); await t.execute({ view: 'first' }); assert.match(fs.readFileSync(path.join(d, 'game-base.js'), 'utf8'), /\/\/ moje/, 'upravený základ se nepřepíše');
  const sample = (v) => /```html\n([\s\S]*?)```/.exec(gameGuide(v))[1], side = "map: ['##############','#............#','#............#','#P.........E.#','##############'], legend: { E: (g, x, y) => g.enemy({ x, y }) },\n  x_map:";
  if (!findBrowser()) { console.log('guard-game OK (bez prohlížeče jen soubory)'); process.exit(0); }
  b = await openBrowser();
  for (const v of ['first', 'top', 'side']) { // po sobě: záložka bez zaměření hru pozastaví
    const f = path.join(d, v + '.html'); fs.writeFileSync(f, v === 'side' ? sample(v).replace('map:', side).replace(/\n {2}legend: \{ C:[^\n]*/, '').replace("g.enemy({ far: 12, speed: 1.9, sense: 7 });", '') : sample(v));
    const p = await b.newPage({ w: 900, h: 600 }); await p.goto(pathToFileURL(f).href); await p.wait(500);
    const [x, y] = await p.eval(`(()=>{const r=document.querySelector('#g-ov button').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await p.click(x, y); await p.wait(250);
    const at = await p.eval('[game.state,game.player.x,game.player.y]'); assert.equal(at[0], 'play', v + ': start'); let far = 0; for (const k of ['w', 'd', 's']) { await p.key(k, { hold: 350 }); const now = await p.eval('[game.player.x,game.player.y]'); far = Math.max(far, Math.hypot(now[0] - at[1], now[1] - at[2])); }
    assert.ok(far > 0.2, v + ': pohyb'); assert.ok(await b.shades(await p.shot()) > 8, v + ': obraz není jednolitý');
    const reach = await p.eval(`(()=>{game.enemies.forEach(e=>{e.speed=0;e.x=-9});return game.things.every(t=>!game.solid(t.x,t.y))&&game.things.length})()`); assert.equal(reach, 4, v + ': klíče a dveře leží na volných místech');
    assert.equal(await p.eval(`(async()=>{for(const t of [...game.things].sort((a,b)=>(a.type==='door')-(b.type==='door'))){if(game.state==='pause')document.querySelector('#g-ov button').click();/* okno bez zaměření hru pozastaví */game.player.vy=0;const n=game.things.length;for(let i=0;i<20&&game.state==='play'&&(i<2||t.type==='door'||game.things.length===n);i++){game.player.x=t.x;game.player.y=t.y;await new Promise(r=>setTimeout(r,100))}}await new Promise(r=>setTimeout(r,600));return game.state})()`), 'win', v + ': výhra');
    assert.deepEqual(await p.eval(`(async()=>{document.querySelector('#g-ov button').click();await new Promise(r=>setTimeout(r,150));const a=[game.state,game.count('key')];game.hurt(9);await new Promise(r=>setTimeout(r,1000));return [...a,game.state,!document.querySelector('#g-ov').hidden]})()`), ['play', 3, 'lose', true], v + ': znovu a prohra');
    assert.deepEqual([...p.events.errors, ...p.events.failed], [], v); await p.close();
  }
  { // chyba v jednom pravidle hru nezastaví (a nahlásí se), pomocná proměnná pod Game.start nevadí
    const f = path.join(d, 'odolnost.html'); fs.writeFileSync(f, `<!doctype html><html lang="cs"><body><script src="game-base.js"></script><script>Game.start({title:'X',view:'top',setup(g){for(let i=0;i<LATE;i++)g.place('note',{x:g.w-1.5,y:g.h-1.5,draw(){throw new Error('kresba')}});g.enemy({far:5,ai:()=>[9,0]})},update(g){g.sound.neni();g.sound.heart();throw new Error('pravidlo')}});const LATE=2;</script></body></html>`);
    const p = await b.newPage({ w: 900, h: 600 }); await p.goto(pathToFileURL(f).href); await p.wait(300); await p.click(...await p.eval(`(()=>{const r=document.querySelector('#g-ov button').getBoundingClientRect();return [r.x+9,r.y+9]})()`)); await p.wait(700);
    assert.deepEqual(await p.eval(`[game.state,game.count('note'),game.time>0.2,game.enemies.every(e=>!game.solid(e.x,e.y))]`), ['play', 2, true, true]); const er = p.events.errors.join(' '); assert.ok(/kresba/.test(er) && /pravidlo/.test(er) && !/LATE/.test(er), er); assert.ok(p.events.errors.length <= 4); await p.close();
  }
  const f = path.join(d, 'top.html'); assert.equal(inlineBase(f, 'udělej hru'), false); assert.equal(inlineBase(f, 'udělej bludiště do html souboru'), true); assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /src="game-base/);
  const p = await b.newPage(); await p.goto(pathToFileURL(f).href); await p.wait(400); assert.equal(await p.eval('game.state'), 'menu'); assert.deepEqual(p.events.errors, []);
  console.log('guard-game OK (3 pohledy: start, pohyb, výhra, znovu, prohra; jeden soubor)');
} finally { await b?.close(); fs.rmSync(d, { recursive: true, force: true }); }
process.exit(0);
