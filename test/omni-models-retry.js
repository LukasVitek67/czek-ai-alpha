// OmniRoute ve startovní špičce odpoví na /v1/models jednou 503 a za vteřinu už normálně. Plugin v kopii od czek-ai (úprava
// models-retry v src/opencode.js) se zeptá znovu, složka má modely a seznam se uloží pro příští start. Původní plugin je vzdá.
//   ZDARMA_OMNIROUTE_ROOT=<omniroute> node test/omni-models-retry.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-retry-')); process.env.XDG_CONFIG_HOME = path.join(base, 'config'); process.env.XDG_DATA_HOME = path.join(base, 'data'); delete process.env.OPENCODE_CONFIG_DIR; delete process.env.OPENCODE_DATA_DIR;
const oc = require('../src/opencode'), src = process.env.OMNI_PLUGIN_DIR || require('../src/omniroute').findPlugin();
if (!src) { console.log('omni-models-retry SKIP (OmniRoute není nainstalovaný)'); process.exit(0); }
const MODELS = Array.from({ length: 9 }, (_, i) => ({ id: 'm' + i, name: 'M' + i })), shim = 'const tool = Object.assign((d) => d, { schema: { string() { const s = { optional: () => s, describe: () => s }; return s; } } });';
async function run(file, fails, message) {
  const mod = await import(pathToFileURL(file).href + '?' + Math.random()); let calls = 0; const saved = [];
  const hook = mod.createOmniRouteConfigHook({ providerId: 'omniroute', baseURL: 'http://127.0.0.1:9/v1', managementReadToken: 'x', features: { diskCache: true, combos: false, enrichment: false, compressionMetadata: false, usableOnly: false } }, {
    cache: new Map(), now: () => 1e9, logger: { debug() {}, info() {}, warn() {}, error() {} }, readAuthJson: async () => ({ omniroute: { type: 'api', key: 'x' } }),
    fetcher: async () => { if (calls++ < fails) throw new Error(message); return MODELS; }, diskSnapshotReader: async () => undefined, diskSnapshotWriter: async (_id, e) => { saved.push(e.rawModels.length); },
  });
  const cfg = { provider: {} }, t = Date.now(); await hook(cfg); return { models: Object.keys(cfg.provider?.['opencode-omniroute']?.models || {}).length, calls, saved, ms: Date.now() - t };
}
(async () => {
  const mine = oc.installOmniPlugin(src); assert(!oc.installOmniPlugin.missed.includes('models-retry'), 'úprava models-retry se v pluginu našla');
  const orig = path.join(base, 'puvodni.mjs'); fs.writeFileSync(orig, fs.readFileSync(path.join(src, 'dist', 'index.js'), 'utf8').replace(/import \{ tool \} from "@opencode-ai\/plugin";/, shim));
  const busy = '@omniroute/opencode-plugin: GET http://127.0.0.1:20129/v1/models failed: 503 Service Unavailable';
  const a = await run(orig, 1, busy), b = await run(mine, 1, busy), c = await run(mine, 1, 'GET … failed: 401 Unauthorized'), d = await run(mine, 99, busy);
  console.log(`původní: ${a.models} modelů, uloženo ${a.saved.length}× · czek-ai: ${b.models} modelů po ${b.ms} ms, uloženo ${b.saved.length}×`);
  assert.deepStrictEqual([a.models, a.saved], [0, []], 'původní plugin seznam vzdá (jinak úprava není potřeba)');
  assert.deepStrictEqual([b.models, b.calls, b.saved], [9, 2, [9]]); assert(b.ms < 2000); assert.strictEqual(c.calls, 1, 'neplatný klíč se znovu nezkouší'); assert.strictEqual(d.calls, 4, 'trvalý výpadek: nejvýš 4 pokusy'); assert(d.ms < 6000);
  fs.rmSync(base, { recursive: true, force: true }); console.log('omni-models-retry OK');
})().catch((e) => { console.error(e); process.exit(1); });
