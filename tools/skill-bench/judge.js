'use strict';
// Psaní: pravidla (rýmy, slabiky, počty slov) umí změřit počítač, smysl a čeština ne. Dva jiné modely proto naslepo
// vypíšou chyby a dají známky; nikdo nehodnotí sám sebe. Výsledek: <složka>/judge.json { "<model>__<úloha>": 0–1 }.
//   node tools/skill-bench/judge.js <složka> [soudce1,soudce2]
const fs = require('fs');
const path = require('path');
const repo = path.join(__dirname, '../..');
const { PROVIDERS } = require(path.join(repo, 'src/providers'));
const DIR = path.resolve(process.argv[2] || '.tmp/skill-bench'), JUDGES = (process.argv[3] || 'gemini:gemini-3.1-flash-lite,gemini:gemini-3.8-flash,groq:openai/gpt-oss-120b').split(',');
const keys = require(path.join(repo, 'private/keys.json')).providers || {}, keyOf = (id) => (typeof keys[id] === 'string' ? keys[id] : keys[id]?.key) || '';
const PROMPT = (kind, text) => `Jsi přísný redaktor českého literárního časopisu. Posuď ${kind}. Měřítko: 10 = vytiskl by ho přední časopis, 5 = slušný amatér, 2 = gramaticky chybné nebo nesouvislé, 0 = nesmysl. Většina textů od strojů patří mezi 1 a 5.
Nejdřív vypiš VŠECHNY jazykové chyby (neexistující slova, špatné tvary, slovosled, vazby) a místa bez smyslu. Pak známkuj.
Odpověz jen JSON: {"chyby":["…"],"cestina":0-10,"smysl":0-10,"obraznost":0-10}

TEXT:
${text}`;
async function ask(j, prompt) {
  const [pid, model] = [j.slice(0, j.indexOf(':')), j.slice(j.indexOf(':') + 1)], p = PROVIDERS.find((x) => x.id === pid);
  for (let i = 0; i < 6; i++) {
    try {
      const r = await fetch(p.baseUrl + '/chat/completions', { method: 'POST', headers: { ...p.headers(keyOf(pid)), 'content-type': 'application/json' }, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], max_tokens: 6000, temperature: 0 }), signal: AbortSignal.timeout(90000) });
      if (r.ok) { const t = (await r.json()).choices?.[0]?.message?.content || ''; const o = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); if ([o.cestina, o.smysl, o.obraznost].every(Number.isFinite)) return o; }
    } catch {}
    await new Promise((s) => setTimeout(s, 12000));
  }
  return null;
}
(async () => {
  const file = path.join(DIR, 'judge.json'), out = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const todo = fs.readdirSync(path.join(DIR, 'answers')).filter((f) => /__write-/.test(f)).map((f) => f.replace('.json', '')).filter((k) => !out[k]);
  await Promise.all([0, 1, 2].map(async () => { while (todo.length) {
    const k = todo.shift(), a = JSON.parse(fs.readFileSync(path.join(DIR, 'answers', k + '.json'), 'utf8')), m = [...a.text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].at(-1)?.[1] || a.text, votes = [];
    if (!m.trim()) { out[k] = { score: 0, votes: [] }; continue; }
    for (const j of JUDGES) { if (votes.length === 2) break; if (j.endsWith(a.model) || j.endsWith('/' + a.model)) continue; const o = await ask(j, PROMPT(/sonet/.test(k) ? 'sonet o zimě' : 'mikropříběh', m.slice(0, 4000))); if (o) votes.push({ j, ...o }); }
    if (votes.length) { const s = votes.map((v) => (Math.max(0, v.cestina - 0.3 * Math.max(0, v.chyby.length - 2)) + v.smysl + v.obraznost) / 30); out[k] = { score: Math.round(s.reduce((x, y) => x + y, 0) / s.length * 1000) / 1000, votes }; console.log(String(Math.round(out[k].score * 100)).padStart(3), k, s.map((x) => Math.round(x * 100)).join('/')); fs.writeFileSync(file, JSON.stringify(out, null, 1)); }
  } }));
  fs.writeFileSync(file, JSON.stringify(out, null, 1)); process.exit(0);
})();
