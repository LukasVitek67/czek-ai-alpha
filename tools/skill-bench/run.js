'use strict';
// Sběr odpovědí na těžké úlohy (tasks.js) přímo od poskytovatelů. Klíče čte z private/keys.json a nikam je nepíše.
//   electron tools/skill-bench/grade.js <složka> media      (jednou: obrázky, video, zvuk)
//   node tools/skill-bench/run.js <složka> "<regex modelů|auto:N>" [filtr úloh]
//   electron tools/skill-bench/grade.js <složka> ; node tools/skill-bench/scores.js <složka>
// Hotové odpovědi se přeskočí, takže běh jde přerušit a pokračovat. Limit nebo výpadek = odpověď chybí, ne nula.
const fs = require('fs');
const path = require('path');
const repo = path.join(__dirname, '../..');
const { ModelRegistry } = require(path.join(repo, 'src/agent'));
const { PROVIDERS } = require(path.join(repo, 'src/providers'));
const E = require(path.join(repo, 'src/evidence'));
const { tasks } = require('./tasks');
const DIR = path.resolve(process.argv[2] || '.tmp/skill-bench'), WANT = process.argv[3] || 'auto:16', FILTER = new RegExp(process.argv[4] || '.');
const MINUTES = Number(process.env.BENCH_MINUTES) || 25, wait = (ms) => new Promise((r) => setTimeout(r, ms));
// OpenCode Zen smí používat jen skutečný OpenCode; ostatní bez stabilní identity modelu
const SKIP = new Set(['opencode', 'pollinations', 'llm7', 'horde']);
const ONLY = process.env.BENCH_PROVIDERS?.split(','); // víc běhů vedle sebe, každý na jiných poskytovatelích
const media = (() => { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'media.json'), 'utf8')); } catch { return {}; } })();

async function ask(p, key, id, task) {
  const m = task.media && media[task.media], content = !m ? task.prompt : [{ type: 'text', text: task.prompt }, ...(m.images || []).map((url) => ({ type: 'image_url', image_url: { url } })), ...(m.audio ? [{ type: 'input_audio', input_audio: { data: m.audio, format: 'wav' } }] : [])];
  // uvažující modely potřebují místo i na přemýšlení; strop stejný pro všechny
  const messages = [{ role: 'user', content }];
  const body = { model: id, messages: process.env.BENCH_LESSONS ? require(path.join(repo, 'src/lessons')).withLessons(messages, id, task.skill) : messages, max_tokens: p.id === 'groq' ? 16000 : Number(process.env.BENCH_MAX) || 32000, stream: true, ...(process.env.BENCH_EFFORT ? { reasoning_effort: process.env.BENCH_EFFORT } : {}) };
  const stop = new AbortController(), first = setTimeout(() => stop.abort(new Error('mlčí 2 minuty')), 120000);
  const t0 = Date.now(), r = await fetch(p.baseUrl + '/chat/completions', { method: 'POST', headers: { ...p.headers(key), 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.any([AbortSignal.timeout(720000), stop.signal]) });
  if (!r.ok) { clearTimeout(first); const e = new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 400).replace(/\s+/g, ' ')}`); e.status = r.status; throw e; }
  let buf = '', text = '', finish = null, model = null; const dec = new TextDecoder();
  for await (const c of r.body) {
    if (c.length > 20) clearTimeout(first);
    buf += dec.decode(c, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l.startsWith('data:') || l.includes('[DONE]')) continue; try { const j = JSON.parse(l.slice(5)); if (j.error) throw Object.assign(new Error(JSON.stringify(j.error).slice(0, 160)), { status: j.error.code || 500, up: true }); const d = j.choices?.[0]; text += d?.delta?.content || ''; finish = d?.finish_reason || finish; model = j.model || model; } catch (e) { if (e.up) throw e; } }
  }
  if (!text.trim()) throw Object.assign(new Error('prázdná odpověď (finish ' + finish + ')'), { status: finish === 'length' ? 299 : 500, ms: Date.now() - t0 });
  return { text: text.replace(/<think>[\s\S]*?<\/think>/g, ''), finish, ms: Date.now() - t0, served: model };
}

(async () => {
  const keys = require(path.resolve(process.env.BENCH_KEYS || path.join(repo, 'private/keys.json'))).providers || {}, keyOf = (id) => (typeof keys[id] === 'string' ? keys[id] : keys[id]?.key) || '';
  const settings = { providers: Object.fromEntries(PROVIDERS.map((p) => [p.id, keyOf(p.id) ? { enabled: true, key: keyOf(p.id) } : {}])), customProviders: [], favorites: [], model: 'auto', fallback: true, tiers: {}, router: 'omniroute', preferFamilies: [] };
  const reg = new ModelRegistry(() => settings), { models } = await reg.list(true), by = new Map();
  for (const m of reg.autoOrder(models.filter((x) => x.usable && x.tools !== false && !SKIP.has(x.provider) && (!ONLY || ONLY.includes(x.provider))), false)) { const k = E.modelKey(m.id); if (!by.has(k)) by.set(k, []); by.get(k).push(m); }
  const auto = /^auto:(\d+)$/.exec(WANT), chosen = auto ? [...by.keys()].slice(0, Number(auto[1])) : [...by.keys()].filter((k) => new RegExp(WANT).test(k));
  // napřed z každého oboru jedna (nejtěžší) úloha: i nedokončený běh pokryje všechny obory
  const HARD = ['cad-design', 'cad-manifold', 'code-pack', 'reverse-cipher', 'mesh-cross', 'web-grid', 'game-2048', 'game-step', 'draw-perspective', 'organic-hand', 'write-sonet', 'see-scene', 'see-video', 'hear-melody'], rank = (t) => (HARD.indexOf(t.id) + 99) % 99;
  const todo = tasks.filter((t) => FILTER.test(t.id) && !(process.env.BENCH_NOMEDIA && t.media)).sort((a, b) => rank(a) - rank(b)); fs.mkdirSync(path.join(DIR, 'answers'), { recursive: true });
  console.log(`${chosen.length} modelů × ${todo.length} úloh: ${chosen.join(', ')}`);
  const end = Date.now() + MINUTES * 60000, busy = new Map(), dead = new Map(); let ok = 0, bad = 0;
  const LIMIT = { zai: 1, gemini: 3, groq: 1, mistral: 2, nvidia: 8, openrouter: 3, kilo: 8, huggingface: 2, ovh: 2, github: 1, orcarouter: 3 };
  const safe = (s) => s.replace(/[^\w.-]/g, '_');
  async function run(k, task) {
    const file = path.join(DIR, 'answers', `${safe(k)}__${task.id}.json`); if (fs.existsSync(file)) return;
    const routes = by.get(k); let why = '';
    for (let round = 0; round < 8 && Date.now() < end; round++) {
      const soon = Math.min(...routes.map((m) => dead.get(m.provider + '/' + m.id) || 0)); // všechny cesty mají pauzu → počkat, ne spálit pokus
      if (soon > end) break;
      if (soon > Date.now()) await wait(soon - Date.now() + Math.random() * 3000);
      for (const m of routes) {
      const p = PROVIDERS.find((x) => x.id === m.provider), route = m.provider + '/' + m.id; if ((dead.get(route) || 0) > Date.now()) continue;
      while ((busy.get(m.provider) || 0) >= (LIMIT[m.provider] || 1)) { await wait(500); if (Date.now() > end) return; }
      busy.set(m.provider, (busy.get(m.provider) || 0) + 1);
      try { const r = await ask(p, keyOf(m.provider), m.id, task); fs.writeFileSync(file, JSON.stringify({ model: k, route, task: task.id, at: new Date().toISOString(), ...r })); ok++; return; } catch (e) {
        why = `${route}: ${e.message}`; const s = e.status; if (s === 299) { fs.writeFileSync(file, JSON.stringify({ model: k, route, task: task.id, at: new Date().toISOString(), text: '', finish: 'length', ms: e.ms || 420000 })); bad++; return; }
        if (e.name === 'TimeoutError') { bad++; console.log('–', k, task.id, 'nestihl 12 minut'); return; }
        if (task.media && [400, 404, 415, 422].includes(s)) { why = 'neumí vstup'; continue; } dead.set(route, Date.now() + (s === 429 ? (/per-day|PerDay|per day|tokens per day|TPD/i.test(e.message) ? 1e9 : 45000) : [401, 402, 403, 404].includes(s) ? 1e9 : /mlčí/.test(e.message) ? 20 * 60000 : 10000));
      } finally { busy.set(m.provider, busy.get(m.provider) - 1); }
      if (why === 'neumí vstup') break;
      }
      if (why === 'neumí vstup') break;
    }
    if (why === 'neumí vstup') return; bad++; console.log('–', k, task.id, why.replace(/(sk-|nvapi-|gsk_|hf_|ghp_|AIza)[\w-]+/g, '***').slice(0, 190));
  }
  await Promise.all(chosen.map(async (k) => { const q = todo.slice(); await Promise.all([0, 1, 2, 3].map(async () => { while (q.length && Date.now() < end) await run(k, q.shift()); })); }));
  console.log(`hotovo: ${ok} odpovědí, ${bad} bez odpovědi, ${Math.round((Date.now() - (end - MINUTES * 60000)) / 1000)} s`); process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
