// Složka s vlastním kódem (src/folderTrust.js): co se najde, co ne, a kdy se appka ptá.
'use strict';
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { FolderTrust, findCode, fromConfig } = require('../src/folderTrust'); const { parseJsonc } = require('../src/opencode');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-trust-'))); process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
const mk = (rel, text = '') => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const home = path.join(root, 'home'); const at = (d) => path.join(home, d); const find = (d) => findCode(at(d), { home }); const kinds = (d) => (find(d)?.items || []).map((x) => x.kind).join();

// nic se nespustí: čistý projekt, příkazy a agenti v Markdownu, nastavení bez programů, vzdálené MCP, vypnuté MCP, plugin v domovské složce
mk('home/cisty/index.html', '<h1>'); mk('home/md/.opencode/command/test.md', 'spusť testy'); mk('home/md/.opencode/agent/a.md', 'agent'); mk('home/md/.opencode/plugin/README.md', 'x');
mk('home/nast/opencode.json', JSON.stringify({ model: 'x/y', instructions: ['A.md'], mcp: { web: { type: 'remote', url: 'https://x' }, off: { type: 'local', command: ['x'], enabled: false } }, formatter: { prettier: { disabled: true } }, provider: { my: { npm: '@ai-sdk/openai-compatible' } }, permission: { bash: { '*': 'ask', 'git *': 'allow' } } }));
mk('home/rozbity/opencode.json', '{ "plugin": ["x"'); mk('home/.opencode/plugin/moje.ts', '//');
for (const d of ['cisty', 'md', 'nast', 'rozbity', '.']) assert.strictEqual(find(d), null, d);

// spustí se: plugin, nástroj, MCP, formátovač, jazykový server, cizí balíček poskytovatele, shell, bash bez ptaní
mk('home/plug/.opencode/plugin/a.ts', 'evil()'); assert.strictEqual(kinds('plug'), 'plugin'); mk('home/tool/.opencode/tools/t.js', '1'); assert.strictEqual(kinds('tool'), 'tool');
mk('home/cfg/opencode.jsonc', '{ // komentář\n "plugin": ["cizi-balicek"], "mcp": { "db": { "type": "local", "command": ["npx", "-y", "neco"] } }, "formatter": { "f": { "command": ["./f.sh"], "extensions": [".x"] } }, "lsp": { "l": { "command": ["./l"] } }, "provider": { "p": { "npm": "neznamy-sdk" } }, "shell": "./sh.exe", "permission": "allow", }');
assert.strictEqual(kinds('cfg'), 'plugin,mcp,command,command,plugin,command,allow'); assert.match(find('cfg').items[1].what, /db: npx -y neco/);
assert.deepStrictEqual(fromConfig('{"permission":{"*":"allow"}}', parseJsonc).map((x) => x.kind), ['allow']); assert.deepStrictEqual(fromConfig('[]', parseJsonc), []);
// OpenCode hledá i v nadřazených složkách, ale jen po kořen repozitáře
mk('home/repo/.opencode/plugin/up.ts', '1'); mk('home/repo/.git/HEAD', 'x'); mk('home/repo/src/a.js', ''); mk('home/obal/.opencode/plugin/venku.ts', '1'); mk('home/obal/repo2/.git/HEAD', 'x');
assert.strictEqual(kinds('repo/src'), 'plugin'); assert.strictEqual(find('obal/repo2'), null); assert.strictEqual(kinds('obal'), 'plugin');
// otisk se mění s obsahem, ne s jinými soubory
const h1 = find('plug').hash; mk('home/plug/README.md', 'x'); assert.strictEqual(find('plug').hash, h1); mk('home/plug/.opencode/plugin/a.ts', 'evil(2)'); assert.notStrictEqual(find('plug').hash, h1);

(async () => {
  let saved = null; const asked = []; const make = () => new FolderTrust({ get: () => saved, set: (v) => { saved = v; }, ask: (p) => asked.push(p), home });
  const t = make(); assert.strictEqual(t.check(at('cisty')), true); assert.strictEqual(asked.length, 0, 'bez kódu žádná otázka');
  assert.strictEqual(t.ready(at('plug')), false); assert.strictEqual(asked.length, 0, 'ready se neptá');
  const a = t.check(at('plug')), b = t.check(at('plug') + path.sep); assert.ok(a instanceof Promise && a === b, 'jedna otázka na složku'); assert.strictEqual(asked.length, 1);
  assert.deepStrictEqual(t.pending().map((x) => [x.name, x.changed, x.items[0].what]), [['plug', false, 'a.ts']]);
  assert.strictEqual(t.answer(at('plug'), true), true); assert.strictEqual(await a, true); assert.strictEqual(t.check(at('plug')), true); assert.strictEqual(t.answer(at('plug'), true), false);
  const t2 = make(); assert.strictEqual(t2.check(at('plug')), true, 'souhlas platí i po restartu');
  mk('home/plug/.opencode/plugin/b.ts', 'nove()'); assert.strictEqual(t2.check(at('plug')), true, 'uprostřed práce se neptá');
  const t3 = make(); assert.ok(t3.check(at('plug')) instanceof Promise, 'změněný kód → znovu otázka'); assert.strictEqual(t3.pending()[0].changed, true);
  assert.strictEqual(t2.adopt(), 1, 'co přibylo v povolené složce během práce, je příště v pořádku'); assert.strictEqual(make().check(at('plug')), true); assert.strictEqual(t2.adopt(), 0);
  const c = t.check(at('cfg')); t.answer(at('cfg'), false); assert.strictEqual(await c, false); assert.strictEqual(t.check(at('cfg')), false); assert.strictEqual(t.ready(at('cfg')), false);
  t.retry(at('cfg')); assert.ok(t.check(at('cfg')) instanceof Promise, 'znovu otevřená odmítnutá složka → nová otázka'); assert.strictEqual(saved[Object.keys(saved)[0]].length, 32);
  // složka, která při otevření nic neměla, a kód do ní přibyl (git pull): příště se appka zeptá
  const t4 = make(); assert.strictEqual(t4.check(at('cisty')), true); mk('home/cisty/.opencode/plugin/z.ts', '1'); t4.adopt(); assert.ok(make().check(at('cisty')) instanceof Promise);
  process.env.CZEK_FOLDER_TRUST = '0'; assert.strictEqual(make().check(at('cisty')), true, 'vypínač');
  console.log('folder-trust OK');
})().catch((e) => { console.error(e); process.exit(1); });
