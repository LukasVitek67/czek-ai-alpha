// Výběr kandidátů tieru ví, co závod o modelech zjistil: mlčící až za ostatní, komu se dotaz nevejde nebo má pauzu nezabírá místo a mezi
// náhradníky jsou aspoň dva modely, které se opravdu ozývají. Data z 26. 12. 2026: tier Max stál na jednom modelu a kroky trvaly 10–25 s.
//   node test/race-voice.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { OmniRoute } = require('../src/omniroute');
const o = new OmniRoute({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'czek-voice-')), log: () => {} });
const M = (p, id) => ({ ref: (['kilo', 'ovh', 'pollinations', 'llm7'].includes(p) ? 'z-' : '') + `${p}/${id}`, provider: p, id });
const list = [M('kilo', 'glyph-cluster'), M('nvidia', 'qwen4-35b'), M('gemini', 'gemini-3.8-flash'), M('orcarouter', 'deepseek-free'), M('zai', 'glm-4.6v-flash'), M('openrouter', 'glm-5.3:free'), M('groq', 'gpt-oss-120b'), M('llm7', 'gemma4'), M('mistral', 'codestral'), M('ovh', 'Qwen3.8-27B'), M('kilo', 'super-vl'), M('kilo', 'particle-1'), M('gemini', 'gemini-3-flash')];
o.baseLists.set('zdarma-max', list);
const now = Date.now(), quiet = { quiet: true }, live = { live: true, ttft: 3000 };
const say = { 'z-kilo/glyph-cluster': live, 'nvidia/qwen4-35b': quiet, 'gemini/gemini-3.8-flash': quiet, 'orcarouter/deepseek-free': { max: 120000 }, 'zai/glm-4.6v-flash': quiet, 'openrouter/glm-5.3:free': { until: now + 60000 }, 'groq/gpt-oss-120b': { max: 24000 }, 'z-kilo/super-vl': live, 'z-kilo/particle-1': live, 'gemini/gemini-3-flash': live };
const old = o.raceCandidates('zdarma-max', 7, 3, 62000);
o.voice = (ref) => say[ref] || {};
const c = o.raceCandidates('zdarma-max', 7, 3, 62000), first = c.slice(0, 7);
const bad = (l) => l.filter((r) => say[r]?.quiet || say[r]?.until || 62000 * 3.2 >= (say[r]?.max ?? Infinity)).length;
assert.ok(bad(old.slice(0, 7)) >= 5, 'dřív: většina míst pro nikoho ' + old); assert.strictEqual(bad(first.slice(0, 5)), 0, 'prvních pět míst jen pro ty, kdo můžou odpovědět ' + first);
assert.strictEqual(first[0], 'z-kilo/glyph-cluster'); assert.ok(first.slice(c.racers, c.racers + 3).filter((r) => say[r]?.live).length >= 1 || first.filter((r) => say[r]?.live).length >= 3, 'živí náhradníci hned po závodnících ' + first);
assert.strictEqual(c[c.length - 1], 'openrouter/glm-5.3:free', 'kdo má pauzu, je až úplně nakonec'); assert.ok(!c.includes('groq/gpt-oss-120b') && !c.includes('orcarouter/deepseek-free'), 'dotaz se jim nevejde');
assert.ok(o.raceCandidates('zdarma-max', 7, 3, 5000).includes('groq/gpt-oss-120b'), 'krátký dotaz smí');
o.voice = () => ({ quiet: true }); assert.ok(o.raceCandidates('zdarma-max', 7, 3, 1000).length >= 5, 'mlčí všichni → tier nesmí být prázdný');
o.voice = () => ({ until: now + 60000 }); assert.ok(o.raceCandidates('zdarma-max', 7, 3, 1000).length >= 5, 'pauza u všech → taky ne');
process.env.ZDARMA_RACE_VOICE = '0'; o.voice = (ref) => say[ref] || {}; assert.deepStrictEqual([...o.raceCandidates('zdarma-max', 7, 3, 62000)], [...old], 'vypínač = staré chování');
console.log(`race-voice OK (místa pro nikoho mezi prvními 7: ${bad(old.slice(0, 7))} → ${bad(first)})`);
