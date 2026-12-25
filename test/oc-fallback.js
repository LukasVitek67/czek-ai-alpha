// Konfigurace OpenCode po výpadku OmniRoute a zpět (src/opencode.js) + úpravy kopie pluginu OmniRoute:
//  1) režim s OmniRoute → záložní režim: poskytovatel zdarma je povolený, výchozí model na něj míří, plugin OmniRoute je pryč,
//     agent má dál postup práce, caveman a výběr skills; zpět s OmniRoute je všechno jako předtím
//  2) všechny úpravy pluginu se v nainstalované verzi OmniRoute najdou, druhý zápis plugin nekopíruje, Gemini nepřijde o parametr
//     `ref` nástroje browser a uložený seznam modelů se nepřepíše prázdným
//   node test/oc-fallback.js   (2. část potřebuje nainstalovaný OmniRoute, jinak se přeskočí)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocfallback-'));
process.env.XDG_CONFIG_HOME = path.join(base, 'config'); process.env.XDG_DATA_HOME = path.join(base, 'data');
delete process.env.OPENCODE_CONFIG_DIR; delete process.env.OPENCODE_DATA_DIR;
const inst = path.join(process.env.APPDATA || '', 'czek-ai', 'omniroute-app', 'node_modules', 'omniroute');
if (!process.env.ZDARMA_OMNIROUTE_ROOT && fs.existsSync(inst)) process.env.ZDARMA_OMNIROUTE_ROOT = inst;
const oc = require('../src/opencode');
const tiers = require('../src/tiers');
const skills = path.join(__dirname, '../skills');
(async () => {
  // plugin: skutečný, když je; jinak prázdný soubor (úpravy se nenajdou a jejich jména se ohlásí)
  let src = null; try { src = require('../src/omniroute').findPlugin(); } catch {}
  if (!src) { src = path.join(base, 'plugin'); fs.mkdirSync(path.join(src, 'dist'), { recursive: true }); fs.writeFileSync(path.join(src, 'package.json'), '{"version":"0"}'); fs.writeFileSync(path.join(src, 'dist/index.js'), 'export default 1;\n'); }
  const real = fs.readFileSync(path.join(src, 'dist/index.js'), 'utf8').length > 1000;
  const models = [{ key: 'kilo/stealth/glyph-cluster', id: 'stealth/glyph-cluster', provider: 'kilo', usable: true, tools: true, context: 256000 }];
  const ov = tiers.overview(models, { tiers: {} }, { autoOrder: (m) => m, isUncensored: () => false });
  const common = { onlyTiers: true, dcp: false, reviewer: true, caveman: true, cavemanSkill: path.join(skills, 'caveman/SKILL.md'), methodSkill: path.join(skills, 'czek-method/SKILL.md'), skillsAllow: ['czek-look'], snapshotOff: false };
  const read = (r) => JSON.parse(fs.readFileSync(r.file, 'utf8'));
  const withOmni = () => read(oc.writeConfig(4999, [], { ...common, omniUrl: 'http://127.0.0.1:9', omniKey: 'k', pluginSrc: src }));
  const without = () => read(oc.writeConfig(4999, models, { ...common, tiers: ov, ocProviders: true }));
  const a = withOmni();
  assert.strictEqual(a.model, 'opencode-omniroute/zdarma-max'); assert.ok(a.enabled_providers.includes('opencode-omniroute'));
  const b = without();
  assert.ok(b.enabled_providers.includes('zdarma'), 'poskytovatel záložního režimu je povolený');
  assert.match(b.model, /^zdarma\//, 'výchozí model míří na záložní proxy'); assert.match(b.small_model, /^zdarma\//);
  assert.ok(b.model.slice(7) in b.provider.zdarma.models, 'a existuje');
  assert.ok(!JSON.stringify(b.plugin || []).includes('omniroute'), 'plugin OmniRoute v záložním režimu není');
  assert.ok(Object.values(b.agent || {}).every((x) => !/opencode-omniroute/.test(x?.model || '')), 'ani žádný agent nemíří na OmniRoute');
  for (const f of ['czek-method.md', 'czek-caveman.md']) assert.ok(b.instructions.some((x) => x.endsWith(f)) && fs.existsSync(b.instructions.find((x) => x.endsWith(f))), f);
  assert.ok(Object.values(b.provider.zdarma.models).some((m) => m.limit.output >= 16000), 'místo na uvažování');
  const c = withOmni(); assert.deepStrictEqual({ ...c, plugin: 0 }, { ...a, plugin: 0 }, 'zpět s OmniRoute je konfigurace jako předtím');
  // čistá instalace bez OmniRoute zůstává bez krátkého seznamu
  fs.rmSync(path.join(base, 'config'), { recursive: true, force: true }); assert.strictEqual(without().enabled_providers, undefined);
  // vypnutí kontroloři se v pokynech nezmiňují
  const tips = (r) => { const cfg = read(oc.writeConfig(4999, models, { ...common, tiers: ov, reviewer: r })); return fs.readFileSync(cfg.instructions.find((x) => x.endsWith('zdarma-agent.md')), 'utf8'); };
  assert.ok(/"reviewer"/.test(tips(true)) && !/reviewer/.test(tips(false)));
  if (!real) { console.log('oc-fallback OK (úpravy pluginu přeskočeny: OmniRoute není nainstalovaný)'); return; }
  fs.rmSync(path.join(base, 'config'), { recursive: true, force: true });
  const entry = oc.installOmniPlugin(src); assert.deepStrictEqual(oc.installOmniPlugin.missed, [], 'všechny úpravy se našly');
  const t = fs.statSync(entry).mtimeMs; oc.installOmniPlugin(src); assert.strictEqual(fs.statSync(entry).mtimeMs, t, 'podruhé se nekopíruje');
  const code = fs.readFileSync(entry, 'utf8'), cut = (from) => code.slice(code.indexOf(from), code.indexOf('\n}\n', code.indexOf(from)) + 3);
  const strip = new Function(`${code.match(/var GEMINI_SCHEMA_KEYS_TO_REMOVE = .*;/)[0]}\n${cut('function isRecord2(')}${cut('function stripSchemaKeys(')}return stripSchemaKeys;`)();
  const schema = { type: 'object', $schema: 'x', properties: { ref: { type: 'string', ref: 'Old' }, url: { $ref: '#/x', type: 'string' } }, additionalProperties: false }; strip(schema);
  assert.deepStrictEqual(schema, { type: 'object', properties: { ref: { type: 'string' }, url: { type: 'string' } } }, 'parametr ref zůstal, odkazy schématu zmizely');
  const mod = await import(pathToFileURL(entry).href), writer = mod.defaultDiskSnapshotWriter || mod.default?.defaultDiskSnapshotWriter || mod._internals?.defaultDiskSnapshotWriter;
  if (writer) {
    process.env.OPENCODE_DATA_DIR = path.join(base, 'data', 'opencode'); const file = () => path.join(process.env.OPENCODE_DATA_DIR, 'plugins', 'omniroute-omniroute.json');
    const e = (m, k) => ({ rawModels: m, rawCombos: k, rawEnrichment: new Map(), rawCompressionCombos: [], rawConnections: [] }), saved = () => { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); return [j.rawModels.length, j.rawCombos.length]; };
    await writer('omniroute', e([1, 2], [1]), 'f'); assert.deepStrictEqual(saved(), [2, 1]); await writer('omniroute', e([], []), 'f'); await writer('omniroute', e([1, 2, 3], []), 'f'); assert.deepStrictEqual(saved(), [2, 1], 'horší seznam dobrou zálohu nepřepíše');
    await writer('omniroute', e([1, 2, 3], [1, 2]), 'f'); assert.deepStrictEqual(saved(), [3, 2]);
    await writer('omniroute', e([], [1, 2, 3, 4]), 'f'); assert.deepStrictEqual(saved(), [3, 2], 'jen tiery nepřepíšou úplný seznam');
    fs.rmSync(file()); await writer('omniroute', e([], [1, 2, 3, 4]), 'f'); assert.deepStrictEqual(saved(), [0, 4], 'bez uloženého seznamu se uloží aspoň tiery (OmniRoute vrátilo na modely 503)');
  } else console.log('(zápis seznamu modelů z modulu nejde zavolat)', Object.keys(mod).slice(0, 8));
  console.log('oc-fallback OK');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} });
