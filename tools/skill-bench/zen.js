'use strict';
// Modely OpenCode Zen (DeepSeek V4.1 Flash aj.) smí volat jen skutečný OpenCode → vlastní server v dočasném profilu.
//   node tools/skill-bench/zen.js <složka> list            dostupnost všech modelů zdarma
//   node tools/skill-bench/zen.js <složka> "<regex>" [filtr úloh]   sběr odpovědí (hotové přeskočí), BENCH_MINUTES
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { tasks } = require('./tasks');
const E = require('../../src/evidence');
const DIR = path.resolve(process.argv[2] || '.tmp/skill-bench'), WANT = process.argv[3] || 'list', FILTER = new RegExp(process.argv[4] || '.');
const PORT = Number(process.env.ZEN_PORT) || 4631, END = Date.now() + (Number(process.env.BENCH_MINUTES) || 1.3) * 60000, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const bin = process.env.OPENCODE_BIN || path.join(process.env.APPDATA || '', 'czek-ai/opencode-bin/opencode.exe'), base = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-zen-')), work = path.join(base, 'w'); fs.mkdirSync(work);
const env = { ...process.env, OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { '*': 'deny' }, share: 'disabled', autoupdate: false, agent: { bench: { mode: 'primary', prompt: 'Answer the task directly in your reply. Do not use tools.', permission: { '*': 'deny' }, tools: { '*': false } } } }) };
for (const [k, d] of [['XDG_CONFIG_HOME', 'c'], ['XDG_DATA_HOME', 'd'], ['XDG_STATE_HOME', 's'], ['XDG_CACHE_HOME', 'h']]) { env[k] = path.join(base, d); fs.mkdirSync(env[k]); }
const start = () => spawn(bin, ['serve', '--port', String(PORT), '--hostname', '127.0.0.1'], { cwd: work, env, windowsHide: true, stdio: 'ignore' });
let child = start();
const url = `http://127.0.0.1:${PORT}`, q = '?directory=' + encodeURIComponent(work), quit = (c) => { child.kill(); setTimeout(() => process.exit(c), 500); };
const post = async (p, b, ms) => { const r = await fetch(url + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b), signal: AbortSignal.timeout(ms) }); const t = await r.text(); if (!r.ok) throw new Error(`HTTP ${r.status} ${t.slice(0, 160)}`); return JSON.parse(t); };
async function ask(id, text, ms) {
  const s = await post('/session', {}, 20000), t = Date.now(); let why = null, until = 0;
  // OpenCode opakuje po limitu sám a potichu → důvod je jen ve stavu relace
  const watch = setInterval(async () => { const st = (await fetch(url + '/session/status' + q).then((r) => r.json()).catch(() => ({})))[s.id]; if (st?.type === 'retry') { until = st.next || 0; why = 'opakuje: ' + String(st.message).slice(0, 200) + (st.next ? ' (další pokus ' + new Date(st.next).toLocaleString('cs') + ')' : ''); if (st.attempt >= 2 || st.next - Date.now() > 60000) post(`/session/${s.id}/abort`, {}, 5000).catch(() => {}); } }, 1500);
  try {
    const r = await post(`/session/${s.id}/message`, { agent: 'bench', model: { providerID: 'opencode', modelID: id }, parts: [{ type: 'text', text }] }, ms);
    if (r.info?.error || why && !(r.parts || []).some((p) => p.text)) throw new Error(why || JSON.stringify(r.info.error).slice(0, 220));
    return { text: (r.parts || []).filter((p) => p.type === 'text').map((p) => p.text).join('\n'), finish: r.info?.finish, ms: Date.now() - t, served: r.info?.modelID, out: r.info?.tokens?.output };
  } catch (e) { await post(`/session/${s.id}/abort`, {}, 5000).catch(() => {}); throw Object.assign(why ? new Error(why) : e, { until }); } finally { clearInterval(watch); }
}
(async () => {
  for (let i = 0; i < 60; i++) { if (await fetch(url + '/config' + q).then((r) => r.ok, () => false)) break; await wait(500); }
  // seznam modelů se stahuje až po startu → počkat na něj a začít znovu, jinak platí starý z binárky
  const cache = path.join(env.XDG_CACHE_HOME, 'opencode'), got = () => { try { return fs.readdirSync(cache).some((f) => /^models.*json$/.test(f)); } catch { return false; } };
  for (let i = 0; i < 40 && !got(); i++) await wait(500);
  if (got()) { child.kill(); await wait(1500); child = start(); for (let i = 0; i < 60; i++) { if (await fetch(url + '/config' + q).then((r) => r.ok, () => false)) break; await wait(500); } } else console.log('seznam modelů se nestáhl, platí vestavěný');
  const cat = await (await fetch(url + '/config/providers' + q)).json(), all = cat.providers.find((p) => p.id === 'opencode')?.models || {}, free = Object.values(all).filter((m) => m.cost?.input === 0 && m.cost?.output === 0 && m.status !== 'deprecated').map((m) => m.id);
  if (WANT === 'list') { const res = await Promise.all(free.map(async (id) => { try { const r = await ask(id, 'Reply with OK.', 60000); return `${id} → ok ${r.ms} ms ${r.text.slice(0, 20).replace(/\s+/g, ' ')}`; } catch (e) { return `${id} → ${e.message.slice(0, 170)}`; } })); console.log(res.join('\n')); return quit(0); }
  const HARD = ['web-grid', 'code-pack', 'cad-manifold', 'mesh-cross', 'reverse-cipher', 'organic-hand', 'write-story', 'draw-perspective', 'game-step', 'code-interp', 'web-layout', 'game-2048', 'reverse-vm', 'cad-gear'], rank = (t) => (HARD.indexOf(t.id) + 99) % 99;
  const todo = tasks.filter((t) => FILTER.test(t.id) && !t.media).sort((a, b) => rank(a) - rank(b)); fs.mkdirSync(path.join(DIR, 'answers'), { recursive: true }); let ok = 0, bad = 0;
  await Promise.all(free.filter((id) => new RegExp(WANT).test(id)).map(async (id) => {
    const k = E.modelKey(id), list = todo.slice(); let stop = 0;
    await Promise.all([0, 1].map(async () => { while (list.length && Date.now() < END && stop < 4) {
      const t = list.shift(), file = path.join(DIR, 'answers', `${k.replace(/[^\w.-]/g, '_')}__${t.id}.json`); if (fs.existsSync(file)) continue;
      try { const r = await ask(id, t.prompt, Math.min(720000, END - Date.now() + 120000)); if (!r.text.trim() && r.finish !== 'length') throw new Error('prázdná odpověď ' + r.finish); fs.writeFileSync(file, JSON.stringify({ model: k, route: 'opencode/' + id, task: t.id, at: new Date().toISOString(), ...r })); ok++; stop = 0; } catch (e) {
        console.log('–', k, t.id, e.message.slice(0, 170));
        if (/usage exceeded|rate limit/i.test(e.message) && e.until > Date.now()) { list.unshift(t); if (Date.now() + 1200000 > END) return; await wait(Math.min(e.until - Date.now() + 5000, 1200000)); continue; } // limit → zkoušet po 20 minutách (čas od serveru je jen odhad a posouvá se)
        bad++; stop++; await wait(15000);
      }
    } }));
  }));
  console.log(`hotovo: ${ok} odpovědí, ${bad} bez odpovědi`); quit(0);
})().catch((e) => { console.error(e.message); quit(1); });
