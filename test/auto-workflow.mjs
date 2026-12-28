// Exercise what OpenCode actually loads after writeConfig, including non-code resources.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'czek-workflow-')));
for (const key of ['XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'XDG_DATA_HOME', 'ZDARMA_USER_DATA', 'ZDARMA_CLAUDE_SKILLS']) {
  process.env[key] = path.join(dir, key);
  fs.mkdirSync(process.env[key]);
}
delete process.env.OPENCODE_CONFIG_DIR;
delete process.env.CZEK_AUTO_PRESET;
delete process.env.CZEK_SKILL_ORDER;
const src = process.env.CZEK_PACKAGED_ASAR ? path.join(process.env.CZEK_PACKAGED_ASAR, 'src') : '../src';
const oc = require(src + '/opencode');
const skills = require(src + '/modelSkills');
const { taskKind, kinds } = require(src + '/taskKind');
const errors = [];
let total = 0;
const check = (name, value, want) => {
  total++;
  try { assert.deepEqual(value, want); } catch { errors.push([name, value, want]); }
};
try {
  assert.ok(path.resolve(oc.GUARD_DIR()).startsWith(dir + path.sep));
  const options = { snapshotOff: true, dcp: false, caveman: false, method: false, skillsAllow: [] };
  oc.writeConfig(49112, [], options);
  const local = file => path.join(oc.GUARD_DIR(), file);
  const plugin = file => import(pathToFileURL(local(file)));
  const rules = local('task-kinds.json');
  check('fresh installation copies task rules', fs.existsSync(rules), true);
  // A stale local copy must be refreshed, while unrelated files stay intact.
  if (fs.existsSync(rules)) {
    fs.writeFileSync(rules, '{"kinds":[]}');
    fs.writeFileSync(local('output-rules.json'), '{"*":"keep this preference"}');
    oc.writeConfig(49112, [], options);
    check('upgrade refreshes rules', JSON.parse(fs.readFileSync(rules)).kinds, kinds);
    check('preserves preferences', JSON.parse(fs.readFileSync(local('output-rules.json'))), { '*': 'keep this preference' });
  }
  // Check a separate fixture directory, leaving the installed module and require cache untouched.
  const fixture = path.join(dir,'partial');
  fs.mkdirSync(fixture);
  fs.copyFileSync(local('task-kind.cjs'),path.join(fixture,'task-kind.cjs'));
  fs.writeFileSync(path.join(fixture,'task-kinds.json'), JSON.stringify({kinds:[
    {id:'broken',skill:'web',re:'['}, {id:'catchall',skill:'web',re:'.*'}, ...kinds
  ]}));
  const warnings = [], warn = console.warn;
  let partial;
  try {
    console.warn = m => warnings.push(m);
    partial = require(path.join(fixture,'task-kind.cjs'));
  } finally { console.warn = warn; }
  check('invalid rule warning count', warnings.length, 2);
  check('valid rules still work', partial.taskKind('Make a game')?.id, 'game');
  check('no accidental catch-all', partial.taskKind('Hello'), null);
  const installed = await plugin('task-kind.mjs');
  const { CzekGuard } = await plugin('index.mjs');
  const init = opts => CzekGuard({directory:dir}, {search:false, look:false, webCheck:false, ...opts});
  const h = await init();
  const names = new Map(oc.presetsData('en').map(p => [p.id, p.nameEn]));
  const cases = [
    ['Vytvoř webový portál pro školu', 'web-design', 'web'],
    ['Vytvor webovy portal', 'web-design', 'web'],
    ['Vytvor webovou aplikaci', 'web-app', 'code'],
    ['Vytvor backend pro webovy portal', 'backend', 'code'],
    ['Build a website for a game studio', 'web-design', 'web'],
    ['Oprav přihlášení na webu', 'bugfix', 'code'],
    ['nevidím bar na záložky, taky se skryje stránka po kliknuti na tecky nebo menu', 'bugfix', 'code'],
    ['nezobrazuje se mi stránka v prohlížeči', 'bugfix', 'code'],
    ['The page disappears when clicking the menu', 'bugfix', 'code'],
    ['Create a game for the browser', 'game-3d', 'game'],
    ['Navrhni ve FigCraftu novou obrazovku', 'ui-design', 'web'],
    ['Vytvoř REST API pro objednávky', 'backend', 'code'],
    ['Refactor the import pipeline', 'refactor', 'code'],
    ['Školní projekt o dopravě', 'school', 'code'],
    ['Build a web app to track sales', 'web-app', 'code'],
    ['Vytvoř 3D model hradu', 'game-3d', 'model3d'],
    ['Napiš mi článek o kávě', null, 'writing'],
    ['Co je to API?', null, null],
    ['Explain how a website works', null, null],
    ['Udělej opravdu hezký web pro kavárnu', 'web-design', 'web'],
    ['Vytvoř jednoduchou stránku pro kavárnu', 'web-design', 'web'],
    ['Build a responsive site for a bakery', 'web-design', 'web'],
    ['Udělej mi webovky pro knihovnu', 'web-design', 'web'],
    ['Design the checkout screen in FigCraft', 'ui-design', 'web'],
  ];
  const conversations = new Map();
  async function turn(sessionID, text, preset, skill, {agent='build', hooks=h, synthetic=false}={}) {
    const id = sessionID + ' / ' + text.slice(0,35);
    const history = conversations.get(sessionID) || [];
    if (!synthetic) history.push({role:'user', content:[{type:'text', text}]});
    conversations.set(sessionID, history);
    const output = { message:{}, parts:[{ type:'text', text, synthetic }] };
    await hooks['chat.message']({sessionID, agent}, output);
    const system = {system:['OpenCode base']};
    await hooks['experimental.chat.system.transform']({sessionID}, system);
    const prompt = system.system.join('\n');
    const active = [...prompt.matchAll(/^# czek-ai preset: (.+)$/gm)].map(x => x[1]);
    check(id + ' active guide', active, preset ? [names.get(preset)] : []);
    check(id + ' route', skills.skill([{role:'system', content:prompt}, ...history]), skill);
    return prompt;
  }
  for (const [i, [text,preset,skill]] of cases.entries()) {
    check('installed vs router ' + text, installed.taskKind(text), taskKind(text));
    await turn('new-' + i, text, preset, skill);
  }
  await turn('switch','Build a website','web-design','web');
  await turn('switch','Pokračuj.','web-design','web');
  await turn('switch','The previous attempt failed because the model provider was overloaded (server error). Continue.','web-design','web');
  const auto = await turn('switch','Fix the login bug','bugfix','code');
  check('automatic guide marked as inferred', auto.includes('automatically selected'), true);
  check('no invented user choice', auto.includes('The user started this chat'), false);
  await turn('switch','Continue','bugfix','code');
  await turn('switch','Now make a game','game-3d','game');
  await turn('switch','czek-ai opened your page in a real browser and clicked through it. Fix the API.','game-3d','game');
  await turn('switch','Build a website','game-3d','game',{synthetic:true});
  await turn('switch','Napiš mi článek o kávě',null,'writing');
  await turn('switch','continue',null,'writing');
  await turn('switch','Teď navrhni ve FigCraftu úvodní obrazovku','ui-design','web');
  await turn('new-0','keep going','web-design','web');
  const manual = await turn('manual','Do it now','backend','code',{agent:'backend'});
  check('manual guide stays explicit', manual.includes('automatically selected'), false);
  await turn('manual','Build a website',null,'web');
  await turn('manual','continue',null,'web');
  await turn('off','Build a website',null,'web',{hooks:await init({autoPreset:false})});
  check('legacy preset', skills.skill([{role:'system',content:'This chat uses the "Web design" playbook.'}]), 'web');
  check('pinned model routing off', (() => {
    process.env.CZEK_SKILL_ORDER='0';
    try { return skills.skill([{role:'user',content:'Build a website'}]); } finally { delete process.env.CZEK_SKILL_ORDER; }
  })(), null);
  console.log('Installed workflow and routing checks ' + (total-errors.length) + '/' + total);
  if (errors.length) console.log('Mismatches [case, actual, expected]', JSON.stringify(errors));
  assert.equal(errors.length,0);
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}
