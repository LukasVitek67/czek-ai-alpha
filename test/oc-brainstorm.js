// Nástroj brainstorm na skutečném OpenCode: falešný model zavolá brainstorm (1× via api, 1× via web) → czek-guard → proxy závodu
// (src/race.js /czek/brainstorm) → silný model (falešný) / webová relace přes schránku (src/brainstorm.js, falešná schránka).
// Kontroluje: agent má nástroj, dostane odpověď silného modelu (zkrácenou) i odpověď z webu po potvrzení člověka, odpověď je uložená
// v projektu (.czek/brainstorm), zrušení z karty vrátí agentovi pokyn nepokračovat; cizí web se neotevře.
// node test/oc-brainstorm.js   (OMNI_PLUGIN_DIR = složka pluginu OmniRoute, když není nainstalovaný)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
const { createRaceProxy } = require('../src/race');
const B = require('../src/brainstorm');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const pluginSrc = process.env.OMNI_PLUGIN_DIR || require('../src/omniroute').findPlugin();
  if (!pluginSrc) { console.log('oc-brainstorm SKIP (plugin OmniRoute není nainstalovaný)'); return; }
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocbrain-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; process.env.XDG_DATA_HOME = env.XDG_DATA_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  const proj = x('proj');

  // falešný „slabý agent“: na zprávu uživatele zavolá brainstorm (via podle textu), po výsledku nástroje odpoví textem
  const toolResults = []; let toolNames = [];
  const model = (id) => ({ id, object: 'model', owned_by: 'omniroute', context_length: 131072, max_output_tokens: 32000, capabilities: { tool_calling: true } });
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const url = req.url.split('?')[0];
      const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (url === '/v1/models') return json({ object: 'list', data: ['m/a', 'zdarma-max'].map(model) });
      if (url === '/api/combos') return json({ combos: [{ id: 'c-max', name: 'zdarma-max', models: [{ kind: 'model', model: 'm/a' }] }] });
      if (url.startsWith('/api/')) return json({ combos: [], data: [] });
      const j = JSON.parse(b);
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!(j.tools || []).length) return res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
      toolNames = j.tools.map((t) => t.function.name);
      const last = j.messages[j.messages.length - 1];
      if (last.role === 'tool') {
        toolResults.push(typeof last.content === 'string' ? last.content : JSON.stringify(last.content));
        return res.end(ch({ role: 'assistant', content: 'Understood, I follow the plan.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
      }
      const txt = JSON.stringify(last.content);
      const args = { question: 'We build a small notes app with 3 tables and 5 users. Which database and which layout? Constraints: offline, one file.', via: /\bweb\b/.test(txt) ? 'web' : 'api', ...(/evil/.test(txt) ? { site: 'evil' } : {}) };
      res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_bs', type: 'function', function: { name: 'brainstorm', arguments: JSON.stringify(args) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));

  // silný model (falešný) + webová relace s falešnou schránkou
  const asked = [];
  const bigAnswer = '1) Use SQLite.\n\n' + 'Detail line about the schema. '.repeat(400);
  let clip = ''; const opened = [];
  const web = B.createWebSession({ clipboard: { read: () => clip, write: (s) => { clip = s; } }, open: (u) => opened.push(u), pollMs: 50 });
  const proxy = createRaceProxy({ target: () => `http://127.0.0.1:${up.address().port}`, candidates: () => [], n: () => 0, graceMs: 100,
    brainstorm: { api: async (q) => { asked.push(q); return { text: bigAnswer, model: 'deepseek-v4-1' }; }, web } });
  const proxyUrl = await proxy.listen(0);
  env.CZEK_BRAINSTORM_URL = proxyUrl + '/czek/brainstorm';
  const oc = require('../src/opencode');
  oc.writeConfig(0, [], { omniUrl: proxyUrl, omniKey: 'test-key', pluginSrc, snapshotOff: true, dcp: false, agentTips: false });

  env.PWD = proj;
  const port = require('./opencode-bin').freePort();
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const send = (sid, text) => post(`/session/${sid}/message`, { model: { providerID: 'opencode-omniroute', modelID: 'zdarma-max' }, parts: [{ type: 'text', text }] });
  const notes = () => { try { return fs.readdirSync(path.join(proj, '.czek', 'brainstorm')); } catch { return []; } };
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    await sleep(2000);

    // 1) via api: odpověď silného modelu (zkrácená) + soubor v projektu
    const s1 = await post('/session', {});
    await send(s1.id, 'plan the database please');
    assert.ok(toolNames.includes('brainstorm'), 'agent má nástroj brainstorm: ' + toolNames.join(','));
    assert.strictEqual(asked.length, 1); assert.match(asked[0], /notes app with 3 tables/);
    const r1 = toolResults.at(-1);
    console.log('  výsledek api (začátek):', r1.slice(0, 160).replace(/\n/g, ' '));
    assert.match(r1, /Answer from deepseek-v4-1 \(saved as .*\.md\)/); assert.match(r1, /Use SQLite/);
    assert.match(r1, /\[cut: \d+ characters in total, full answer in /); assert.ok(r1.length < B.MAX_ANSWER + 1200, 'odpověď zkrácená, agent ji nečte celou');
    assert.strictEqual(notes().length, 1);
    assert.ok(fs.readFileSync(path.join(proj, '.czek', 'brainstorm', notes()[0]), 'utf8').includes(bigAnswer.slice(-60)), 'celé znění v souboru');

    // 2) via web: zadání do schránky, chat otevřen, člověk zkopíruje odpověď a potvrdí → agent ji dostane
    const s2 = await post('/session', {});
    const done = send(s2.id, 'ask the web chat please');
    for (let i = 0; i < 60 && !web.state(); i++) await sleep(250);
    assert.ok(web.state(), 'relace čeká na člověka'); assert.deepStrictEqual(opened, ['https://chat.deepseek.com/']);
    assert.ok(clip.includes('notes app with 3 tables') && clip.startsWith(B.PREAMBLE), 'zadání ve schránce');
    assert.strictEqual(web.state().candidate, null);
    clip = 'Recommendation: SQLite in WAL mode.\n1. One file notes.db\n2. Tables users, notes, tags';
    for (let i = 0; i < 40 && !web.state().candidate; i++) await sleep(100);
    assert.deepStrictEqual(web.act('use'), { ok: true });
    await done;
    const r2 = toolResults.at(-1);
    assert.match(r2, /Answer from DeepSeek web chat \(saved as .*\.md\)/); assert.match(r2, /SQLite in WAL mode/);
    assert.strictEqual(notes().length, 2);

    // 3) zrušení z karty → agent dostane pokyn nepokračovat; cizí web se neotevře
    const s3 = await post('/session', {});
    const canceled = send(s3.id, 'ask the web chat once more');
    for (let i = 0; i < 60 && !web.state(); i++) await sleep(250);
    assert.deepStrictEqual(web.act('cancel'), { ok: true });
    await canceled;
    assert.match(toolResults.at(-1), /cancelled the web brainstorm with DeepSeek\. Do not ask again/);
    const s4 = await post('/session', {});
    await send(s4.id, 'ask the web chat evil');
    assert.match(toolResults.at(-1), /failed: .*(unknown site|evil)/i);
    assert.deepStrictEqual(opened, ['https://chat.deepseek.com/', 'https://chat.deepseek.com/'], 'cizí web se neotevřel');
    console.log(`oc-brainstorm OK (skutečný OpenCode + czek-guard: api → odpověď zkrácená + soubor, web → schránka, potvrzení, zrušení, cizí web odmítnut; nástroje: ${toolNames.join(', ')})`);
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close(); proxy.close();
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
