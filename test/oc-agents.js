// Programy s předplatným v chatu (src/agents, src/guard/agents.mjs) na skutečném OpenCode s napodobeninami programů:
// kroky jako nástroje, oprávnění dialogem OpenCode, zákaz příkazu, který by smazal domovskou složku, Stop zastaví program,
// další zpráva pokračuje v téže konverzaci, přechod z jiného modelu předá rozhovor, limit a placené API řekne lidsky,
// „vrátit zpět“ vrátí soubory. Program dostane jen zprávu uživatele, žádné naše výzvy.
//   OPENCODE_BIN=<opencode> node test/oc-agents.js [claude|codex|antigravity]     bez jména všechny tři najednou
//   REAL=1 [MODEL=<id>] … node test/oc-agents.js codex     malý úkol pro SKUTEČNÝ program přihlášený v počítači (čerpá limit plánu)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn, spawnSync } = require('child_process');
const only = process.argv[2];
if (!only) { // každý program zvlášť, ať se napodobeniny nepletou; najednou, ať to netrvá
  let left = 3, bad = 0;
  for (const w of ['claude', 'codex', 'antigravity']) spawn(process.execPath, [__filename, w], { stdio: 'inherit', windowsHide: true }).on('close', (c) => { bad += c ? 1 : 0; if (!--left) { console.log(bad ? 'oc-agents FAILED' : 'oc-agents OK (3 programy)'); process.exit(bad ? 1 : 0); } });
} else main().then(() => process.exit(0), (e) => { console.error('oc-agents FAILED:', only, e.stack || e); process.exit(1); });

async function main() {
  { const { permissionFor: P } = await import('../src/guard/agents.mjs'), d = path.resolve('/projekt'), k = (f, kind = 'edit') => P({ kind, input: { file_path: f } }, 't', d).permission; // co se ptá na co
    assert.deepStrictEqual([k(path.join(d, 'a', 'b.js')), k(path.resolve('/jinde/b.js')), k(path.resolve('/jinde/b.js'), 'read'), k(path.join(d, '..x', 'b.js')), k('b.js')], ['edit', 'external_directory', 'external_directory', 'edit', 'edit']); }
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocag-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const fake = path.join(__dirname, 'fixtures/agent-fake.js'), flog = path.join(base, 'fake.jsonl'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const real = !!process.env.REAL; if (real) for (const k of Object.keys(process.env)) if (/^(?:ANTHROPIC_|CLAUDE)/.test(k)) delete process.env[k]; // spuštěno z Claude Code
  if (!real) Object.assign(process.env, { CZEK_LOST_MS: '1500', FAKE_LOG: flog, CZEK_CLAUDE_BIN: fake, CZEK_CODEX_BIN: fake, CZEK_AGY_BIN: fake });
  const servers = [], make = http.createServer; http.createServer = (...a) => { const s = make(...a); servers.push(s); return s; };
  const { createAgents } = require('../src/agents'), { findOpencode, serveEnv } = require('../src/opencodeServer'); require('./opencode-bin').requireOpencode();
  const settings = {}, plans = [], agents = createAgents({ plan: (_sid, items) => plans.push(items.map((i) => i.status).join(' ')), settings: () => settings, save: () => {}, file: () => path.join(base, 'agents.json'), log: (...a) => process.env.V && console.log(...a) });
  await agents.listen(); http.createServer = make; await agents.toggle(only, true); const st = (await agents.state()).list.find((a) => a.id === only);
  assert.strictEqual(st.state, 'in'); assert.ok(st.on && st.models.length, 'zapnutý, modely známé');
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: path.join(os.tmpdir(), 'czek-real-cache') });
  delete env.OPENCODE_CONFIG_DIR; delete env.OPENCODE_DATA_DIR; env.CZEK_GUARD_LOG = path.join(base, 'guard.jsonl'); Object.assign(env, { npm_config_registry: 'http://127.0.0.1:9/', npm_config_fetch_retries: '0' }); // prázdný profil by čekal na stažení pluginu z npm (31. 12. 2026 i minutu)
  const block = agents.configure(env), prov = 'agent-' + only, model = process.env.MODEL || Object.keys(block[prov].models)[0], tool = env.CZEK_AGENTS;
  const seenTools = []; const up = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }).on('end', () => { const j = JSON.parse(b || '{}'); seenTools.push((j.tools || []).map((t) => t.function.name)); const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`; r.writeHead(200, { 'content-type': 'text/event-stream' }); r.end(ch({ role: 'assistant', content: 'Odpověď jiného modelu.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const cfg = x('config/opencode'); fs.writeFileSync(path.join(cfg, 'opencode.json'), JSON.stringify({ plugin: ['file:///' + path.join(__dirname, '../src/guard/index.mjs').replace(/\\/g, '/')], model: 'bench/m', small_model: 'bench/m', permission: { edit: 'ask', bash: 'ask' },
    provider: { ...block, bench: { npm: '@ai-sdk/openai-compatible', name: 'Bench', options: { baseURL: `http://127.0.0.1:${up.address().port}/v1`, apiKey: 'x' }, models: { m: { name: 'm', tool_call: true, limit: { context: 131072, output: 32000 } } } } } }));
  const proj = x('projekt č'); for (const f of ['a.txt', 'b.txt']) fs.writeFileSync(path.join(proj, f), f); const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: proj, windowsHide: true }); git('init', '-q'); git('add', '.'); git('commit', '-qm', 'start');
  env.PWD = proj; const port = 5400 + Math.floor(Math.random() * 400), u = `http://127.0.0.1:${port}`, q = '?directory=' + encodeURIComponent(proj);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const J = async (p, o = {}) => { const r = await fetch(u + p + q, { ...o, headers: { 'content-type': 'application/json' } }), t = await r.text(); assert.ok(r.ok, `${p}: HTTP ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : null; };
  const post = (p, b) => J(p, { method: 'POST', body: JSON.stringify(b) }), log = () => fs.readFileSync(flog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const until = async (f, why, s = 20) => { for (let i = 0; i < s * 10; i++) { const v = await f(); if (v) return v; await sleep(100); } throw new Error('nedočkal jsem se: ' + why); };
  try {
    for (let k = 0; k < 200; k++) { try { await fetch(u + '/', { signal: AbortSignal.timeout(2000) }); break; } catch { await sleep(200); } }
    const ses = await post('/session', {}), M = { providerID: prov, modelID: model }, file = path.join(proj, 'nový soubor.txt');
    const say = (text, m = M, parts = []) => post(`/session/${ses.id}/message`, { model: m, parts: [{ type: 'text', text }, ...parts] });
    const perms = [], replier = (reply) => { let on = true; (async () => { while (on) { for (const p of await J('/permission')) { if (!on || perms.some((y) => y.id === p.id)) continue; perms.push(p); await post(`/permission/${p.id}/reply`, { reply }); } await sleep(60); } })().catch(() => {}); return () => { on = false; }; };
    const all = async () => J(`/session/${ses.id}/message`), texts = (m) => m.parts.filter((p) => p.type === 'text').map((p) => p.text).join('');
    if (real) {
      const off = replier('once'), t0 = Date.now(), task = (only === 'codex' ? 'Use your apply_patch tool (not the shell) to create' : 'Create') + ' the file hello.txt containing the single word ahoj, then run the shell command `node --version` and tell me its output in one short sentence.' + (process.env.PLAN ? ' First write a task list with three items using your task list tool and keep it up to date while you work.' : '');
      await post(`/session/${ses.id}/message`, { model: M, ...(process.env.EFFORT ? { variant: process.env.EFFORT } : {}), parts: [{ type: 'text', text: task }] }); const t1 = Date.now(); await say('Which file did you create a moment ago? Answer with its name only.'); off();
      for (const m of await all()) for (const p of m.parts) if (/^(?:text|reasoning|tool|patch)$/.test(p.type)) console.log(`  ${m.info.role[0]} ${p.type}:`, (p.type === 'tool' ? `${p.tool} „${p.state.input?.description}“ ${p.state.status} → ${p.state.output}` : p.files?.join(', ') || p.text || '').replace(/\s+/g, ' ').slice(0, 260));
      { const t = (await all()).flatMap((m) => m.parts).filter((p) => p.type === 'tool'); for (const p of t) console.log('  karta:', JSON.stringify({ ...p.state.input, id: undefined, description: undefined }).slice(0, 160), JSON.stringify(p.state.metadata?.filediff || null)?.slice(0, 200)); assert.ok(t.some((p) => p.state.input.kind === 'edit' && p.state.metadata?.filediff?.additions > 0), 'úprava má rozdíl'); assert.ok(t.some((p) => p.state.input.kind === 'bash' && /node --version/.test(p.state.input.command) && /v\d+/.test(p.state.output)), 'příkaz má výstup'); }
      if (process.env.PLAN) { console.log('  seznam úkolů:', plans.join(' | ') || 'žádný'); assert.ok(plans.length > 1, 'program poslal svůj seznam'); }
      console.log(`${st.plan}, ${model}: úkol ${((t1 - t0) / 1000).toFixed(1)} s, dotaz ${((Date.now() - t1) / 1000).toFixed(1)} s, oprávnění ${perms.map((p) => p.permission + ':' + p.patterns[0].slice(-60)).join(' | ')}`);
      assert.strictEqual(fs.readFileSync(path.join(proj, 'hello.txt'), 'utf8').trim(), 'ahoj'); assert.match(texts((await all()).at(-1)), /hello\.txt/); console.log(`oc-agents ${only} SKUTEČNÝ OK`); return;
    }
    // 1) práce s povolením: kroky, pořadí, výsledek; vlastní seznam úkolů programu jde do okna, ne mezi kroky
    let off = replier('once'); await say('udělej práci'); off(); assert.ok(plans.includes('now todo todo') && plans.at(-1) === 'done done now', 'seznam úkolů: ' + plans.join(' | ')); let ms = (await all()).filter((m) => m.info.role === 'assistant'), tools = ms.flatMap((m) => m.parts.filter((p) => p.type === 'tool'));
    assert.deepStrictEqual(perms.map((p) => p.permission), ['edit', 'bash'], 'dvě žádosti o oprávnění'); assert.deepStrictEqual(perms[1].patterns, ['node --version']);
    assert.strictEqual(fs.readFileSync(file, 'utf8').trim(), 'od programu ' + (only === 'antigravity' ? 'agy' : only));
    assert.deepStrictEqual(tools.map((t) => t.tool), [tool, tool, tool]); assert.ok(tools.every((t) => t.state.status === 'completed'), JSON.stringify(tools.map((t) => t.state)));
    assert.match(tools[0].state.input.description, /a\.txt, b\.txt/, 'čtení za sebou = jeden krok'); assert.match(tools[1].state.input.description, /nový soubor\.txt/); assert.strictEqual(tools[2].state.input.description, 'node --version'); assert.match(tools[2].state.output, /v24\.0\.0/);
    assert.strictEqual(ms.map(texts).join('|').replace(/\|+/g, '|').replace(/^\||\|$/g, ''), 'Začínám. |Hotovo, soubor je na místě.');
    await sleep(2500); assert.strictEqual(log().filter((l) => l.text).length, 1, 'žádné naše výzvy navíc'); assert.strictEqual(log().find((l) => l.text).text, 'udělej práci', 'program dostal přesně to, co uživatel napsal'); assert.strictEqual(log().find((l) => l.text).cwd, proj);
    // otevřené zadání: další kola dostane program sám a skončí, když už nic nemá (src/guard/ongoing.mjs)
    { const s2 = await post('/session', {}), stop2 = replier('once'), pred = log().length, varianta = only === 'codex' ? 'low' : 'high'; await post(`/session/${s2.id}/message`, { model: M, variant: varianta, parts: [{ type: 'text', text: 'vylepšuj dál' }] });
      await until(async () => log().slice(pred).some((l) => /keep going, round 3/.test(l.text || '')), 'třetí kolo', 30).catch((e) => { console.error(log().slice(pred).map((l) => l.text || '').join('|').slice(0, 600), '\n', fs.readFileSync(env.CZEK_GUARD_LOG, 'utf8').split('\n').filter((l) => /ongoing|error/.test(l)).join('\n').slice(0, 1500)); throw e; }); await sleep(2600); stop2(); const kola = log().slice(pred).filter((l) => l.text).map((l) => /round (\d+)/.exec(l.text)?.[1] || l.text.trim().slice(0, 12)); assert.deepStrictEqual(kola, ['vylepšuj dál', '2', '3'], 'kola: ' + kola.join(' | '));
      const lidi = (await J(`/session/${s2.id}/message`)).filter((m) => m.info.role === 'user'); assert.deepStrictEqual(lidi.map((m) => m.info.model.variant), [varianta, varianta, varianta], 'další kola mají stejnou sílu přemýšlení'); console.log('  otevřené zadání: 3 kola, konec sám'); }
    // 2) pokračování v téže konverzaci, obrázek (Codex dočasný soubor po tahu uklidí)
    const tmpBefore = new Set(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('czek-codex-')));
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    await say('co víš?', M, [{ type: 'file', mime: 'image/png', filename: 'x.png', url: 'data:image/png;base64,' + png }]); ms = await all(); assert.strictEqual(texts(ms.at(-1)), 'Vím: jen svoje, zpráva 2.'); assert.strictEqual(log().filter((l) => l.text).at(-1).images, 1, 'obrázek došel');
    if (only === 'codex') assert.deepStrictEqual(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('czek-codex-') && !tmpBefore.has(f)), [], 'dočasný obrázek Codexu se uklidil');
    // 3) jiný model a zpět: program dostane, co zmeškal; cizí model nevidí nástroje programů
    await say('ahoj', { providerID: 'bench', modelID: 'm' }); assert.ok(seenTools.filter((t) => t.length).every((t) => !t.includes(tool)), 'nástroj programu ostatní modely nedostanou');
    await say('co víš teď?'); ms = await all(); assert.match(texts(ms.at(-1)), /dosavadní rozhovor/); const got = log().filter((l) => l.text).at(-1).text; assert.match(got, /Odpověď jiného modelu\./); assert.ok(!/udělej práci/.test(got), 'co už zná, znovu nedostane');
    // 4) nebezpečný příkaz neprojde ani s „povolit“, zamítnutí uživatele program dostane
    off = replier('once'); await say('smaž všechno'); off(); assert.strictEqual(texts((await all()).at(-1)), 'Nesmím.'); assert.ok(!perms.some((p) => /rm -rf/.test(p.patterns[0])), 'na smazání domovské složky se ani neptá');
    fs.unlinkSync(file); off = replier('reject'); await say('udělej práci znovu').catch(() => {}); off(); assert.ok(!fs.existsSync(file), 'zamítnutá úprava neproběhla'); await until(async () => !Object.keys(await J('/session/status')).length, 'klid po zamítnutí');
    // 5) Stop zastaví program a další zpráva zase funguje
    const wait = say('běž dlouho').catch(() => {}); await until(() => log().some((l) => /dlouho/.test(l.text || '')), 'dlouhá práce'); await sleep(700);
    servers.at(-1).closeAllConnections(); await sleep(1500); const running = (await all()).at(-1).parts.filter((p) => p.type === 'tool').at(-1); // přerušené spojení mezi pluginem a appkou práci nezastaví a krok nezčervená
    assert.strictEqual(running.state.status, 'running', JSON.stringify(running.state)); assert.ok(!log().some((l) => l.interrupt), 'program běží dál');
    await post(`/session/${ses.id}/abort`, {}); await wait; await until(() => log().some((l) => l.interrupt), 'přerušení programu');
    const halted = (await all()).at(-1).parts.filter((p) => p.type === 'tool').at(-1); assert.deepStrictEqual([halted.state.status, halted.state.output], ['completed', 'Stopped by the user.'], 'zastavený krok není chyba');
    await say('co víš po zastavení?'); assert.match(texts((await all()).at(-1)), /^Vím: jen svoje/);
    // 5b) program u kroku neřekne, že skončil, a chce svolení k dalšímu: chat nesmí zůstat stát (živě 31. 12. 2026: 10 hodin)
    { off = replier('once'); const t = Date.now(); await say('ztracený konec'); off(); const m = (await all()).filter((x) => x.info.role === 'assistant').slice(-3).flatMap((x) => x.parts); assert.match(texts((await all()).at(-1)), /Pokračoval jsem/); assert.ok(m.filter((x) => x.type === 'tool').every((x) => x.state.status === 'completed')); assert.ok(Date.now() - t < 12000, 'čekání ' + (Date.now() - t)); }
    // 5c) příkaz, který maže mimo projekt: dotaz „složka mimo projekt“, ne obyčejný příkaz (ten bývá povolený), a zamítnutí platí
    { const n = perms.length; off = replier('reject'); await say('sáhni ven').catch(() => {}); off(); const p = perms.slice(n); assert.deepStrictEqual(p.map((x) => x.permission), ['external_directory']); assert.match(p[0].patterns[0], /czek-neexistuje\/\*$/); await until(async () => !Object.keys(await J('/session/status')).length, 'klid po zamítnutí ven'); }
    // 6) limit plánu lidsky, chat žije dál
    await say('limit'); assert.match(texts((await all()).at(-1)), /narazil na limit/); 
    // 7) po restartu appky pokračuje stejná konverzace; ztracená začne znovu s celým rozhovorem
    const native = JSON.parse(fs.readFileSync(path.join(base, 'agents.json'), 'utf8'))[ses.id][only].native; for (const r of agents.runs.values()) r.close(); agents.runs.clear();
    await say('co víš po restartu?'); assert.ok(log().some((l) => l.resumed === native), 'otevřela se dřívější konverzace'); assert.match(texts((await all()).at(-1)), /jen svoje/);
    [...agents.runs.values()][0].mem.native = 'ztracena'; for (const r of agents.runs.values()) r.close(); await say('co víš po ztrátě?'); assert.match(texts((await all()).at(-1)), /dosavadní rozhovor/); assert.match(log().filter((l) => l.text).at(-1).text, /udělej práci/);
    // 8) vrátit zpět: soubor, který vytvořil program, zmizí
    off = replier('once'); await say('udělej práci naposledy'); off(); assert.ok(fs.existsSync(file)); await sleep(1500); const users = (await all()).filter((m) => m.info.role === 'user'); await post(`/session/${ses.id}/revert`, { messageID: users.at(-1).info.id }); assert.ok(!fs.existsSync(file), 'vrátit zpět vrátilo i práci programu');
    // 9) zpráva poslaná během práce se neztratí ani nezdvojí; režim plánu nic nezmění
    await post(`/session/${ses.id}/unrevert`, {}).catch(() => {}); if (fs.existsSync(file)) fs.unlinkSync(file);
    const slow = say('udělej práci a pak'); await until(async () => (await J('/permission')).length, 'žádost'); const second = say('co víš mezitím?'); await sleep(400); off = replier('once'); await slow; await second; off();
    assert.strictEqual(log().filter((l) => /co víš mezitím/.test(l.text || l.steer || '')).length, 1, 'zpráva během práce došla právě jednou'); if (only !== 'codex') await until(async () => /Vím: /.test(texts((await all()).at(-1))), 'odpověď na zprávu poslanou během práce');
    if (fs.existsSync(file)) fs.unlinkSync(file); off = replier('once'); await post(`/session/${ses.id}/message`, { model: M, agent: 'plan', parts: [{ type: 'text', text: 'udělej práci v plánu' }] }); off(); assert.ok(!fs.existsSync(file), 'režim plánu soubor nevytvořil');
    // 10) placené API: nic se neodešle (včetně Antigravity)
    const before = log().filter((l) => l.text).length; for (const r of agents.runs.values()) r.close(); require('../src/agents/proc').OS_ENV.FAKE_API = only === 'antigravity' ? 'agy' : only;
    const s2 = await agents.state(true); assert.strictEqual(s2.list.find((a) => a.id === only).state, 'api');
    await say('udělej práci za peníze'); assert.match(texts((await all()).at(-1)), /placené API/); assert.strictEqual(log().filter((l) => l.text).length, before, 'placenému API úkol neodešel');
    console.log(`oc-agents ${only} OK: ${tools.length} kroky, ${perms.length} žádostí o oprávnění`);
  } catch (e) { if (process.env.V) { console.log(fs.readFileSync(flog, 'utf8').slice(-3000)); try { console.log(JSON.stringify((await J('/session').then((s) => J(`/session/${s[0].id}/message`))).slice(-2), null, 1).slice(0, 5000)); } catch {} } throw e; } finally { agents.stop(); up.close(); if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); else child.kill('SIGKILL'); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch {} }
}
