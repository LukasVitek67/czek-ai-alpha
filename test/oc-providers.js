// OpenCode „Připojit poskytovatele“: s ocProviders (výchozí ve Zdarmě) se nepíše enabled_providers ["zdarma"],
// takže dialog se seznamem webů (Z.AI…) zůstane vidět; tierlisty Zdarmy jsou dál bez jednotlivých modelů.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
process.env.XDG_CONFIG_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zdarma-ocprov-'));
delete process.env.OPENCODE_CONFIG_DIR;
const oc = require('../src/opencode');
const tiers = require('../src/tiers');
const models = [{ key: 'kilo/stealth/glyph-cluster', id: 'stealth/glyph-cluster', provider: 'kilo', usable: true, tools: true, context: 256000 }];
const ov = tiers.overview(models, { tiers: {} }, { autoOrder: (m) => m, isUncensored: () => false });
const read = (r) => JSON.parse(fs.readFileSync(r.file, 'utf8'));
let c = read(oc.writeConfig(4999, models, { tiers: ov, onlyTiers: true, ocProviders: false }));
assert.deepStrictEqual(c.enabled_providers, ['zdarma'], 'bez ocProviders jen Zdarma');
c = read(oc.writeConfig(4999, models, { tiers: ov, onlyTiers: true, ocProviders: true }));
assert.strictEqual(c.enabled_providers, undefined, 'ocProviders: omezení zmizí');
assert.ok(Object.keys(c.provider.zdarma.models).every((k) => !k.includes('/')), 'Zdarma dál jen tierlisty');
const u = read(oc.writeConfig(4999, models, { tiers: ov, onlyTiers: true, ocProviders: true }));
u.enabled_providers = ['zdarma', 'zai']; fs.writeFileSync(oc.writeConfig(4999, models, { tiers: ov, onlyTiers: true, ocProviders: true }).file, JSON.stringify(u));
c = read(oc.writeConfig(4999, models, { tiers: ov, onlyTiers: true, ocProviders: true }));
assert.deepStrictEqual(c.enabled_providers, ['zdarma', 'zai'], 'vlastní enabled_providers uživatele se nemaže');
// napojení přes OmniRoute: krátký seznam poskytovatelů místo všech 324 (skládání katalogu blokovalo server 1,1 s na dotaz)
const inst = path.join(process.env.APPDATA || '', 'czek-ai', 'omniroute-app', 'node_modules', 'omniroute'); // plugin OmniRoute je součást jeho instalace
if (!process.env.ZDARMA_OMNIROUTE_ROOT && fs.existsSync(inst)) process.env.ZDARMA_OMNIROUTE_ROOT = inst;
if (!process.env.ZDARMA_OMNIROUTE_ROOT) { console.log('oc-providers OK (krátký seznam přeskočen: chybí ZDARMA_OMNIROUTE_ROOT)'); process.exit(0); }
const O = { tiers: ov, onlyTiers: true, ocProviders: true, omniUrl: 'http://127.0.0.1:9', omniKey: 'k', dcp: false }, file = oc.writeConfig(4999, [], O).file;
const put = (f) => { const j = JSON.parse(fs.readFileSync(file, 'utf8')); f(j); fs.writeFileSync(file, JSON.stringify(j)); };
put((j) => { delete j.enabled_providers; j.provider = { ...j.provider, 'muj-server': { name: 'x' } }; });
c = read(oc.writeConfig(4999, [], O));
for (const id of ['openai', 'github-copilot', 'xai', 'opencode', 'opencode-omniroute', 'muj-server']) assert.ok(c.enabled_providers.includes(id), id);
assert.ok(c.enabled_providers.length < 80); assert.strictEqual(oc.writeConfig(4999, [], O).changed, false, 'podruhé beze změny (jinak by se OpenCode pořád restartoval)');
put((j) => { j.enabled_providers = ['openai']; }); assert.deepStrictEqual(read(oc.writeConfig(4999, [], O)).enabled_providers, ['openai'], 'vlastní seznam uživatele zůstává');
console.log('oc-providers OK');
