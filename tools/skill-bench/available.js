'use strict';
// Dostupnost úplně všech modelů všech poskytovatelů s klíčem (i bez klíče): drobný dotaz na každou cestu.
//   node tools/skill-bench/available.js <složka>   → <složka>/available.json (cesta → ok / limit / mlčí / chyba)
const fs = require('fs');
const path = require('path');
const repo = path.join(__dirname, '../..');
const { ModelRegistry } = require(path.join(repo, 'src/agent'));
const { PROVIDERS } = require(path.join(repo, 'src/providers'));
const E = require(path.join(repo, 'src/evidence'));
const DIR = path.resolve(process.argv[2] || '.tmp/skill-bench'), END = Date.now() + (Number(process.env.MINUTES) || 1.6) * 60000;
(async () => {
  const keys = require(path.resolve(process.env.BENCH_KEYS || path.join(repo, 'private/keys.json'))).providers || {}, keyOf = (id) => (typeof keys[id] === 'string' ? keys[id] : keys[id]?.key) || '';
  const settings = { providers: Object.fromEntries(PROVIDERS.map((p) => [p.id, keyOf(p.id) ? { enabled: true, key: keyOf(p.id) } : {}])), customProviders: [], favorites: [], model: 'auto', fallback: true, tiers: {}, router: 'omniroute', preferFamilies: [] };
  const { models } = await new ModelRegistry(() => settings).list(true), out = {};
  const ids = [...new Set(models.map((m) => m.provider))];
  await Promise.all(ids.filter((id) => !['opencode', 'horde'].includes(id)).map(async (id) => { // OpenCode Zen: zen.js přes skutečný OpenCode
    const p = PROVIDERS.find((x) => x.id === id), q = models.filter((m) => m.provider === id);
    await Promise.all(Array.from({ length: id === 'nvidia' ? 12 : id === 'ovh' || id === 'zai' ? 1 : 4 }, async () => {
      while (q.length) {
        const m = q.shift(), rec = out[id + '/' + m.id] = { key: E.modelKey(m.id), usable: m.usable !== false, tools: m.tools };
        if (!m.usable) { rec.state = 'neplatí zdarma'; continue; } if (Date.now() > END) { rec.state = 'nezkoušeno'; continue; }
        const t = Date.now();
        try {
          const r = await fetch(p.baseUrl + '/chat/completions', { method: 'POST', headers: { ...p.headers(keyOf(id)), 'content-type': 'application/json' }, signal: AbortSignal.timeout(40000), body: JSON.stringify({ model: m.id, messages: [{ role: 'user', content: 'Reply with OK.' }], max_tokens: 300 }) });
          const b = (await r.text()).slice(0, 400).replace(/\s+/g, ' ').replace(/(sk-|nvapi-|gsk_|hf_|ghp_|AIza)[\w-]+/g, '***');
          rec.state = r.ok ? 'ok' : r.status === 429 ? 'limit' : 'chyba ' + r.status; if (!r.ok) rec.why = b.slice(0, 160);
        } catch (e) { rec.state = e.name === 'TimeoutError' ? 'mlčí 40 s' : 'chyba ' + e.message.slice(0, 60); }
        rec.ms = Date.now() - t;
      }
    }));
  }));
  fs.writeFileSync(path.join(DIR, 'available.json'), JSON.stringify(out, null, 1));
  for (const id of ids) { const v = Object.entries(out).filter(([k]) => k.startsWith(id + '/')), by = {}; for (const [k, r] of v) (by[r.state] ||= []).push(k.slice(id.length + 1)); console.log('##', id, v.length); for (const [s, l] of Object.entries(by)) console.log('  ', s, l.length, s === 'neplatí zdarma' ? '' : l.slice(0, 40).join(' ')); }
  process.exit(0);
})();
