'use strict';
// IT 59: warm-hold patch (IT 57) doložen na úrovni config hooku, bez Electronu a bez sítě.
//
// Contetxt (IT 54/57/58): když pozadí pluginu stáhne /v1/models a selže (OmniRoute nedostupný na 2. startu),
// dosázelo in-memory cache katalogu prázdným seznamem modelů s budoucím TTL. Další vyhodnocení configu pak
// místo teplého katalogu publikovalo prázdný „stub“ provider entry. IT 57 opravila cache.set tak, že při
// selhání refreshu a přítomné diskové snapshotě drží v cache data snapshotu. IT 58 ověřila v celé appce, že
// do 60 s po firstOk se prázdný pickér neprojeví (0× vs 0×) – mechanismus ale zůstal prokázán jen čtením kódu.
//
// Tady: reálný dist pluginu se nainjektovanými dependencemi (fetcher hodí chybu = 503, diskSnapshotReader
// vrací snapshot, vlastní cache a hodiny). Scénář:
//   1) vyhodnocení #1 (studená cache) → warm start ze snapshotu (50 modelů) a na pozadí doRefresh, který selže;
//   2) vyhodnocení #2 v rámci TTL → čte cache (toto by v appce nastalo při zpětném vyhodnocení configu,
//      např. reload stránky / znovu otevření pickéru).
// Očekávaný rozdíl: BEZ patche servíruje #2 prázdný block (0 modelů) = otrávená cache; S patchem 50 modelů.
//
// Spuštění: node test/omni-warmhold.js   (OMNI_PLUGIN_DIST=<…>/@omniroute/opencode-plugin pro ruční swapp)
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { pathToFileURL } = require('url');

// Kde leží originální dist pluginu: 1) env prepis, 2) lokátor appky (src/omniroute.findPlugin – Windows
// globální npm / ZDARMA_OMNIROUTE_ROOT / lokální instalace czek-ai), 3) fallback na tomto Linux PC (OmniRoute
// pod benchmark node_modules). Vrací cestu ke složce @omniroute/opencode-plugin nebo null.
function locatePluginDist() {
  if (process.env.OMNI_PLUGIN_DIST) return process.env.OMNI_PLUGIN_DIST;
  try {
    const p = require('../src/omniroute').findPlugin();
    if (p) return p;
  } catch { /* modul nedostupný → jdi na fallback */ }
  const home = os.homedir();
  const candidates = [
    path.join(home, '.local', 'share', 'czek-bench', 'node_modules', 'omniroute'),
    path.join(home, '.czek-ai', 'omniroute-app', 'node_modules', 'omniroute'),
  ];
  for (const root of candidates) {
    const dir = path.join(root, '@omniroute', 'opencode-plugin');
    if (fs.existsSync(path.join(dir, 'dist', 'index.js'))) return dir;
  }
  return null;
}
const pluginDir = locatePluginDist();
assert.ok(pluginDir && fs.existsSync(path.join(pluginDir, 'dist', 'index.js')),
  'dist @omniroute/opencode-plugin nenalezen (OMNI_PLUGIN_DIST=<…>/@omniroute/opencode-plugin)');
const distSrc = fs.readFileSync(path.join(pluginDir, 'dist', 'index.js'), 'utf8');

// 1) Dist importuje `tool` z @opencode-ai/plugin, který u distu není (proto appka instaluje NO_DEP náhradu).
//    Nahradíme import shimem, ať se modul dá načíst – logika config hooku se tím nemění (tool se v něm nepoužívá).
const IMPORT_RE = /import \{ tool \} from "@opencode-ai\/plugin";/;
const TOOL_SHIM = 'const tool = Object.assign((def) => def, { schema: { string() { const s = { optional: () => s, describe: () => s }; return s; } } });';
assert.ok(IMPORT_RE.test(distSrc), 'v distu nenalezen import { tool } z @opencode-ai/plugin – dist se změnil');
const baseSrc = distSrc.replace(IMPORT_RE, TOOL_SHIM);

// 2) Warm-hold replace PŘESNĕ jako v src/opencode.js installOmniPlugin (je-li dist posunut, assert hlásí).
const WARM_HOLD_TARGET = `        cache.set(cacheKey, {
          rawModels: localRawModels,
          rawCombos: localRawCombos,
          rawEnrichment: localRawEnrichment,
          rawCompressionCombos: localRawCompressionCombos,
          rawConnections: localRawConnections,
          expiresAt: now() + resolved.modelCacheTtl
        });`;
const WARM_HOLD_REPL = `        /*czek-warm-hold*/ cache.set(cacheKey, modelsFetchThrew && warmSnapshot ? {
          rawModels: warmSnapshot.rawModels,
          rawCombos: warmSnapshot.rawCombos,
          rawEnrichment: warmSnapshot.rawEnrichment,
          rawCompressionCombos: warmSnapshot.rawCompressionCombos,
          rawConnections: warmSnapshot.rawConnections,
          expiresAt: now() + resolved.modelCacheTtl
        } : {
          rawModels: localRawModels,
          rawCombos: localRawCombos,
          rawEnrichment: localRawEnrichment,
          rawCompressionCombos: localRawCompressionCombos,
          rawConnections: localRawConnections,
          expiresAt: now() + resolved.modelCacheTtl
        });`;
assert.strictEqual(distSrc.split(WARM_HOLD_TARGET).length, 2,
  'replace target warm-hold se v distu nenalézá exactly 1× – dist se změnil, patch je třeba ověřit');
const patchedSrc = baseSrc.replace(WARM_HOLD_TARGET, () => WARM_HOLD_REPL);

const N_MODELS = 50;
const SNAPSHOT_MODELS = Array.from({ length: N_MODELS }, (_, i) => ({ id: `unit-model-${i}`, name: `Unit Model ${i}` }));
const PROVIDER_KEY = 'opencode-omniroute'; // resolveOmniRoutePluginOptions přidá prefix opencode-

async function runArm(file) {
  const mod = await import(pathToFileURL(file).href);
  assert.strictEqual(typeof mod.createOmniRouteConfigHook, 'function', 'createOmniRouteConfigHook není exportován');
  const cache = new Map();
  const clock = { t: 1_000_000_000 }; // zmražené hodiny → TTL (300 s) nevyprší mezi vyhodnoceními
  let fetchCalls = 0;
  const deps = {
    cache,
    now: () => clock.t,
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    readAuthJson: async () => ({ omniroute: { type: 'api', key: 'unit-test-key' } }),
    fetcher: async () => { fetchCalls++; throw new Error('simulovaný výpadek OmniRoute (503)'); },
    diskSnapshotReader: async () => ({
      rawModels: SNAPSHOT_MODELS,
      rawCombos: [],
      rawEnrichment: new Map(),
      rawCompressionCombos: [],
      rawConnections: [],
      writtenAt: clock.t - 5000,
    }),
    diskSnapshotWriter: async () => {},
  };
  const opts = {
    providerId: 'omniroute',
    baseURL: 'http://127.0.0.1:9/v1',
    managementReadToken: 'unit-test-mgmt',
    features: { diskCache: true, combos: false, enrichment: false, compressionMetadata: false, usableOnly: false },
  };
  const hook = mod.createOmniRouteConfigHook(opts, deps);

  // Vyhodnocení #1: studená cache → warm start ze snapshotu, doRefresh poběží na pozadí a selže.
  const in1 = { provider: {} };
  await hook(in1);
  const firstModels = Object.keys(in1.provider?.[PROVIDER_KEY]?.models || {}).length;

  // Počkej, až doRefresh zapíše cache (je fire-and-forget; fetcher háže chybu hned, takže to trvá řádově ms).
  const t0 = Date.now();
  while (cache.size === 0 && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 20));
  assert.ok(cache.size > 0, 'doRefresh nikdy nenastavil cache (background refresh neběží?)');
  const cachedEntry = [...cache.values()][0];
  const cachedModels = (cachedEntry.rawModels || []).length;

  // Vyhodnocení #2 v rámci TTL: čte cache – tady se objeví rozdíl mezi rukama.
  const in2 = { provider: {} };
  await hook(in2);
  const secondModels = Object.keys(in2.provider?.[PROVIDER_KEY]?.models || {}).length;

  return { firstModels, cachedModels, secondModels, fetchCalls };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-warmhold-'));
  const unpatchedFile = path.join(tmp, 'unpatched.mjs');
  const patchedFile = path.join(tmp, 'patched.mjs');
  fs.writeFileSync(unpatchedFile, baseSrc);
  fs.writeFileSync(patchedFile, patchedSrc);

  const un = await runArm(unpatchedFile);
  const pa = await runArm(patchedFile);
  console.log(`BEZ patche : eval#1=${un.firstModels} modelů, cache po refresh=${un.cachedModels}, eval#2=${un.secondModels} modelů (fetcher volán ${un.fetchCalls}×)`);
  console.log(`S patchem  : eval#1=${pa.firstModels} modelů, cache po refresh=${pa.cachedModels}, eval#2=${pa.secondModels} modelů (fetcher volán ${pa.fetchCalls}×)`);

  // 1. vyhodnocení musí na obou rukách servisovat warm snapshot.
  assert.strictEqual(un.firstModels, N_MODELS, 'BEZ patche: eval#1 by měl servisovat snapshot');
  assert.strictEqual(pa.firstModels, N_MODELS, 'S patchem: eval#1 by měl servisovat snapshot');
  // pozadí musí refresher skutečně doběhnout a selhat.
  assert.ok(un.fetchCalls >= 1 && pa.fetchCalls >= 1, 'background doRefresh nebyl volán');
  // 2. vyhodnocení = rozhodující rozdíl: otrávená cache vs warm hold.
  assert.strictEqual(un.cachedModels, 0, 'BEZ patche: cache po selhání musí zůstat otrávená (0) – otherwise test nic neměří');
  assert.strictEqual(un.secondModels, 0, 'BEZ patche: eval#2 musí servisovat prázdný block (prázdný pickér)');
  assert.strictEqual(pa.cachedModels, N_MODELS, 'S patchem: cache musí držet data snapshotu');
  assert.strictEqual(pa.secondModels, N_MODELS, 'S patchem: eval#2 musí servisovat snapshot (pickér se nevyprázdní)');

  console.log('PASS: warm-hold patch zabraňuje otrávené cache na úrovni config hooku (0 vs ' + N_MODELS + ' modelů v eval#2).');
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
})().catch((e) => { console.error('FAIL:', e && e.message ? e.message : e); process.exit(1); });