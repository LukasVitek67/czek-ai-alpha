// Presety chatu v czek-guard (src/guard/presets.mjs + hooky v index.mjs): agent zprávy uživatele → plán a skills
// presetu na konci systémového promptu relace (základní prompt OpenCode zůstává), jiný agent preset vypne,
// titulek relace bez playbooku, poškozená data = žádné presety, presets:false = vypnuto. Bez OpenCode, ~0,1 s.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadPresets, presetBlock, isTitleRequest } from '../src/guard/presets.mjs';
import { CzekGuard } from '../src/guard/index.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-gpreset-'));
const file = path.join(dir, 'plugins', 'czek-guard', 'presets.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify({ agents: {
  'web-design': { id: 'web-design', name: 'Web design', skills: ['impeccable', 'ui-ux-pro-max', 'BAD SKILL', 5], plan: '## Plan\n1. Do the design thing.' },
  empty: { id: 'empty', name: 'No plan', skills: ['x'], plan: '   ' },
} }));

// 1) načtení: preset bez plánu vynechán, neplatná jména skills pryč, chybějící / poškozený soubor = {}
const p = loadPresets(file);
assert.deepStrictEqual(Object.keys(p), ['web-design']);
assert.deepStrictEqual(p['web-design'].skills, ['impeccable', 'ui-ux-pro-max']);
assert.deepStrictEqual(loadPresets(path.join(dir, 'chybi.json')), {});
fs.writeFileSync(path.join(dir, 'bad.json'), '{rozbite');
assert.deepStrictEqual(loadPresets(path.join(dir, 'bad.json')), {});

// 2) text do systémového promptu
const b = presetBlock(p['web-design']);
assert.match(b, /czek-ai preset: Web design/);
assert.match(b, /guides are listed at the end/);
assert.match(b, /1\. Do the design thing\./);
assert.ok(!presetBlock({ ...p['web-design'], skills: [] }).includes('skill tool'), 'bez skills žádná výzva k načítání');
assert.ok(isTitleRequest(['You are a title generator. Output only a title.']) && !isTitleRequest(['You are OpenCode, the best coding agent.']));

// 3) hooky pluginu
const BASE = 'You are OpenCode, the best coding agent.';
const userSkills = path.join(dir, 'user-skills');
for (const [root, name, body] of [
  [path.join(dir, 'skills'), 'impeccable', 'Design instructions.\n\nLast line of design instructions.'],
  [userSkills, 'ui-ux-pro-max', 'Usability instructions.\n\nLast line of usability instructions.'],
]) {
  const folder = path.join(root, name);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: What the guide is for. Second sentence with trigger words.\n---\n${body}\n`);
}
const h = await CzekGuard({}, { presetsFile: file, userSkills, search: false, look: false });
const sys = async (sessionID) => { const o = { system: [BASE] }; await h['experimental.chat.system.transform']({ sessionID, model: {} }, o); return o.system; };
const msg = (sessionID, agent) => h['chat.message']({ sessionID, agent }, { message: {}, parts: [{ type: 'text', text: 'udělej landing page' }] });
assert.strictEqual((await sys('s1')).length, 1, 'relace bez zprávy s presetem: beze změny');
await msg('s1', 'web-design');
let s = await sys('s1');
assert.strictEqual(s.length, 2, 'preset přidán');
assert.strictEqual(s[0], BASE, 'základní prompt OpenCode zůstává');
assert.match(s[1], /czek-ai preset: Web design[\s\S]*Do the design thing/);
const edit = { sessionID: 's1', tool: 'write', callID: 'regression-write' };
assert.match(s[1], /- `impeccable`: [^\n]*\(/);
assert.doesNotMatch(s[1], /Last line of design instructions/); // jen ukazatel, ne celý návod
assert.match(s[1], /- `ui-ux-pro-max`: /);
assert.match(s[1], /- `impeccable`: What the guide is for\. \(/); // jen první věta popisu
await h['tool.execute.before'](edit, { args: {} });
assert.match((await sys('s1'))[1], /- `ui-ux-pro-max`: /);
assert.strictEqual((await sys('s1')).length, 2, 'i v dalších krocích téže relace');
assert.strictEqual((await sys('s2')).length, 1, 'jiná relace bez presetu');
const t = { system: ['You are a title generator. Output only a title.'] };
await h['experimental.chat.system.transform']({ sessionID: 's1', model: {} }, t);
assert.strictEqual(t.system.length, 1, 'titulek relace bez playbooku');
await msg('s1', 'build');
assert.strictEqual((await sys('s1')).length, 1, 'přepnutí na build preset vypne');
await msg('s1', 'web-design');
assert.strictEqual((await sys('s1')).length, 2, 'zpět na preset');

// 4) vypínač
const off = await CzekGuard({}, { presetsFile: file, presets: false, search: false, look: false });
await off['chat.message']({ sessionID: 's9', agent: 'web-design' }, { message: {}, parts: [] });
const o2 = { system: [BASE] };
await off['experimental.chat.system.transform']({ sessionID: 's9', model: {} }, o2);
assert.strictEqual(o2.system.length, 1, 'presets:false = nic');

// 5) kombinace presetů (preset-extras.json): výslovně po relaci, pending z rozepsaného chatu, duplicita, bez primárního
const file2 = path.join(path.dirname(file), 'presets2.json');
fs.writeFileSync(file2, JSON.stringify({ agents: {
  'web-design': { id: 'web-design', name: 'Web design', skills: ['impeccable'], plan: '## Plan\n1. Design.' },
  backend: { id: 'backend', name: 'Backend', skills: ['api-design'], plan: '## Plan\n1. Build the API.' },
  game: { id: 'game', name: 'Game', skills: [], plan: '## Plan\n1. Make the game.' },
} }));
const xf = path.join(dir, 'preset-extras.json');
const writeX = (j) => { fs.writeFileSync(xf, JSON.stringify(j)); const t2 = new Date(Date.now() + Math.random() * 1e6); fs.utimesSync(xf, t2, t2); };
writeX({ sessions: { c1: ['backend', 'web-design', 'BAD!', 'nope'] }, pending: null });
const hc = await CzekGuard({}, { presetsFile: file2, extrasFile: xf, search: false, look: false });
const sysC = async (sessionID) => { const o = { system: [BASE] }; await hc['experimental.chat.system.transform']({ sessionID, model: {} }, o); return o.system; };
const msgC = (sessionID, agent) => hc['chat.message']({ sessionID, agent }, { message: {}, parts: [{ type: 'text', text: 'udělej web s API' }] });
await msgC('c1', 'web-design');
s = await sysC('c1');
assert.strictEqual(s.length, 3, 'primární + 1 přidaný (duplicita primárního, neplatné a neznámé pryč)');
assert.match(s[1], /czek-ai preset: Web design/);
assert.match(s[2], /combined preset: Backend[\s\S]*"Web design" playbook wins[\s\S]*Build the API/);
assert.match(s[2], /Preset skills unavailable in the installed library: api-design/);
assert.equal(s.join('\n').match(/- `impeccable`: /g).length, 1);
await hc['tool.execute.before']({ sessionID: 'c1', tool: 'bash', callID: 'missing-skill' }, { args: { command: 'echo ready' } });
// pending: rozepsaný chat → převezme 1. zpráva nové relace, další relace už ne (jen do 15 min)
writeX({ sessions: {}, pending: { extras: ['game'], at: Date.now() } });
await msgC('c2', 'backend');
s = await sysC('c2');
assert.strictEqual(s.length, 3); assert.match(s[2], /combined preset: Game[\s\S]*"Backend" playbook wins/);
writeX({ sessions: {}, pending: { extras: ['game'], at: Date.now() - 16 * 60e3 } });
await msgC('c3', 'backend');
assert.strictEqual((await sysC('c3')).length, 2, 'starý pending se nepřevezme');
// výslovný stav relace přebije převzatý pending (odebrání kombinace v běžícím chatu)
writeX({ sessions: { c2: [] }, pending: null });
assert.strictEqual((await sysC('c2')).length, 2, 'kombinace odebrána za běhu');
// přidaný preset bez primárního (build) → vlastní text
writeX({ sessions: { c4: ['game'] }, pending: null });
await msgC('c4', 'build');
s = await sysC('c4');
assert.strictEqual(s.length, 2); assert.match(s[1], /added the "Game" preset/);
fs.writeFileSync(xf, '{rozbite'); fs.utimesSync(xf, new Date(), new Date(Date.now() + 5e6));
assert.strictEqual((await sysC('c4')).length, 1, 'poškozený soubor = bez kombinací');

const rulesFile = path.join(path.dirname(file2), 'output-rules.json');
fs.writeFileSync(rulesFile, JSON.stringify({ '*': 'GLOBAL', game: 'GAME', backend: 'API', build: 'GENERAL' }));
writeX({ sessions: { c2: ['game'] }, pending: null });
assert.match((await sysC('c2')).at(-1), /GLOBAL\s+GAME\s+API$/);
await msgC('c2', 'build');
assert.match((await sysC('c2')).at(-1), /GLOBAL\s+GAME\s+GENERAL$/);
assert.match((await sysC('other')).at(-1), /GLOBAL$/);
fs.writeFileSync(rulesFile, '{}');
assert.equal((await sysC('other')).length, 1);
fs.rmSync(dir, { recursive: true, force: true });
console.log('guard-presets OK (načtení + filtr skills, blok, preset podle agenta relace, build vypne, titulek bez playbooku, vypínač, kombinace: relace/pending/duplicita/bez primárního)');
