// Benchmark kontextu: kolik práce agent zvládne, než se mu zaplní okno a OpenCode zkrátí historii.
// Skutečný OpenCode + konfigurace czek-ai (preset Web design, guard, DCP, pravidla, skills uživatele) + falešný model,
// který dělá vždy totéž: načte povinné skills presetu, pak čte 40 souborů po 7 600 znacích a skončí. Počet tokenů
// počítá ze skutečné délky dotazu (2,62 znaku na token, změřeno na logu uživatele 10. 12.: 179,6k znaků = 68 488).
// Falešný model si po zkrácení pamatuje, kde byl (skutečný model čte znovu → skutečnost je horší). 0 API volání.
//   node test/bench-context.js [štítek]     env: OPENCODE_BIN, SKILLS_SRC (výchozí ~/.claude/skills), FILES=40,
//   ALL_SKILLS=0 (výchozí 1 = uživatel má zapnuté „Všechny skills“), BENCH_OUT=<json>, KEEP=1
//   RACE=1 = dotazy jdou přes proxy czek-ai (src/race.js) jako v appce → shrnutí historie skládá czek-ai sama
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');

const FILES = Number(process.env.FILES || 40);
const ALL = process.env.ALL_SKILLS !== '0';
const label = process.argv[2] || 'run';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tok = (chars) => Math.round(chars / 2.62);
const repo = path.join(__dirname, '..');

(async () => {
  const realHome = os.homedir();
  const skillsSrc = process.env.SKILLS_SRC || path.join(realHome, '.claude', 'skills');
  const pluginSrc = process.env.OMNI_PLUGIN_DIR || require('../src/omniroute').findPlugin();
  if (!pluginSrc) throw new Error('plugin OmniRoute nenalezen (OMNI_PLUGIN_DIR)');
  const bin = process.env.OPENCODE_BIN || findOpencode();
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'czek-ctx-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  // domovská složka testu: kopie SKILL.md a CLAUDE.md uživatele (jen kopie, nikdy odkaz do skutečných dat)
  const home = x('home');
  if (fs.existsSync(skillsSrc)) {
    for (const d of fs.readdirSync(skillsSrc, { withFileTypes: true })) {
      const f = path.join(skillsSrc, d.name, 'SKILL.md');
      if (!fs.existsSync(f)) continue;
      fs.mkdirSync(path.join(home, '.claude', 'skills', d.name), { recursive: true });
      fs.copyFileSync(f, path.join(home, '.claude', 'skills', d.name, 'SKILL.md'));
    }
    const md = path.join(realHome, '.claude', 'CLAUDE.md');
    if (fs.existsSync(md)) fs.copyFileSync(md, path.join(home, '.claude', 'CLAUDE.md'));
  }
  const env = serveEnv({ ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME;
  process.env.XDG_DATA_HOME = env.XDG_DATA_HOME;
  delete process.env.OPENCODE_CONFIG_DIR;
  const proj = x('proj');
  env.PWD = proj;
  for (let i = 1; i <= FILES; i++) {
    let s = ''; let n = 0;
    while (s.length < 7600) s += `// ${i}.${n} section header navigation footer color spacing typography ${(i * 7919 + n++ * 104729) % 99991}\n`;
    fs.writeFileSync(path.join(proj, `part${String(i).padStart(2, '0')}.css`), s);
  }

  const oc = require('../src/opencode');
  const preset = oc.presetsData('en').find((p) => p.id === 'web-design');
  const m = { calls: 0, steps: 0, compactions: 0, tokensSent: 0, filesRead: 0, firstPrompt: 0, floors: [], perCycle: [], skillsAsked: 0, skillsFailed: 0, system: 0, tools: 0 };
  let skillsDone = false; let justCompacted = false; let cycleFiles = 0; let finished = false; let callNo = 0; let later = [];
  let proxy = null; let localSeen = 0;
  // metadata combo přesně jako skutečný OmniRoute uživatele (context_length 96000, výstup 65535 → czek-ai pošle 16000)
  const model = (id) => ({ id, object: 'model', owned_by: 'combo', root: id, context_length: 96000, max_input_tokens: 96000, max_output_tokens: 65535, input_modalities: ['text'], output_modalities: ['text'], capabilities: { tool_calling: true } });
  const up = http.createServer((req, res) => {
    let b = ''; req.setEncoding('utf8'); req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const url = req.url.split('?')[0];
      const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (process.env.BENCH_DEBUG) console.error(req.method, url);
      // limit comba plugin počítá ze členů → člen musí být v seznamu modelů
      if (url === '/v1/models') return json({ object: 'list', data: [model('zdarma-max'), model('zdarma-low'), { ...model('zai/glm-4.7-flash'), owned_by: 'zai', context_length: 200000, max_input_tokens: 200000, max_output_tokens: 16000 }] });
      if (url === '/api/combos') return json({ combos: ['zdarma-max', 'zdarma-low'].map((n) => ({ id: n, name: n, strategy: 'priority', config: { maxRetries: 0 }, context_length: 96000, computed_context_length: 96000, isHidden: false, models: [{ id: n + '-1', kind: 'model', model: 'zai/glm-4.7-flash', providerId: 'zai', weight: 0 }] })) });
      if (url.startsWith('/api/combos')) return json({ combos: [] });
      if (!url.endsWith('/chat/completions')) return json({ data: [] });
      const j = JSON.parse(b);
      const prompt = tok(JSON.stringify(j.messages).length + JSON.stringify(j.tools || []).length);
      const agent = (j.tools || []).length > 0;
      const sysText = j.messages.filter((x) => x.role === 'system').map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('\n');
      const isTitle = !agent && /title generator|generate a title/i.test(sysText);
      m.calls++; if (!isTitle) { m.tokensSent += prompt; m.max = Math.max(m.max || 0, prompt); }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ch = (d, f, usage) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }], ...(usage ? { usage } : {}) })}\n\n`;
      const usage = { prompt_tokens: prompt, completion_tokens: 60, total_tokens: prompt + 60 };
      const say = (text) => res.end(ch({ role: 'assistant', content: text }, null) + ch({}, 'stop', usage) + 'data: [DONE]\n\n');
      const call = (list) => res.end(ch({ role: 'assistant', tool_calls: list.map((t, i) => ({ index: i, id: `call_${++callNo}`, type: 'function', function: { name: t[0], arguments: JSON.stringify(t[1]) } })) }, null) + ch({}, 'tool_calls', usage) + 'data: [DONE]\n\n');
      if (isTitle) return say('Benchmark');
      if (!agent) {
        m.compactions++; justCompacted = true; m.perCycle.push(cycleFiles); cycleFiles = 0;
        return say(`## Objective\nBuild the site.\n## Progress\nRead ${m.filesRead} of ${FILES} files.\n## Next\nRead the next file.\n` + '- note about layout and spacing decisions\n'.repeat(60));
      }
      m.steps++;
      // shrnutí, které složila proxy sama, falešný model neviděl → počítat je podle ní
      if (proxy && (proxy.stats.summaries || 0) > localSeen) {
        localSeen = proxy.stats.summaries; m.compactions++; justCompacted = true; m.perCycle.push(cycleFiles); cycleFiles = 0;
        const sum = j.messages.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).find((x) => x.includes('## Objective') && x.includes('## Relevant Files'));
        m.localSummaryInContext = !!sum; m.localSummaryHasFiles = !!sum && /part\d\d\.css/.test(sum);
      }
      if (!m.firstPrompt) { m.firstPrompt = prompt; m.system = tok(JSON.stringify(j.messages.filter((x) => x.role === 'system')).length); m.tools = tok(JSON.stringify(j.tools).length);
        if (process.env.BENCH_FIRST_OUT) fs.writeFileSync(process.env.BENCH_FIRST_OUT, JSON.stringify({ messages: j.messages, tools: j.tools }, null, 1)); }
      if (justCompacted) {
        m.floors.push(prompt); justCompacted = false;
        if (process.env.BENCH_DUMP) console.error('po zkrácení:', j.messages.map((x) => `${x.role}${x.tool_calls ? '(' + x.tool_calls.map((t) => t.function.name) + ')' : ''} ${tok(JSON.stringify(x).length)}`).join(' | '));
      }
      if (!skillsDone) {
        // poslechne pokyn presetu v promptu: co chce „před prvním nástrojem“, načte najednou; zbytek postupně
        // (jeden skill po každých 4 souborech), aby se před i po načetly nakonec stejné skills
        skillsDone = true;
        const asked = (sysText.match(/load these skills with the skill tool[^:]*:\s*((?:`[a-z0-9-]+`(?:, )?)+)/) || [])[1];
        const first = asked ? [...asked.matchAll(/`([a-z0-9-]+)`/g)].map((x) => x[1]) : preset.skills;
        later = preset.skills.filter((n) => !first.includes(n));
        m.skillsFirst = first.length; m.skillsAsked = preset.skills.length;
        return call(first.map((name) => ['skill', { name }]));
      }
      if (later.length && m.filesRead >= (m.skillsAsked - later.length - m.skillsFirst + 1) * 4) return call([['skill', { name: later.shift() }]]);
      if (m.filesRead < FILES && m.steps < FILES * 3 + 30) {
        m.filesRead++; cycleFiles++;
        return call([['read', { filePath: path.join(proj, `part${String(m.filesRead).padStart(2, '0')}.css`) }]]);
      }
      finished = true; m.perCycle.push(cycleFiles);
      return say('DONE');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  let omniUrl = `http://127.0.0.1:${up.address().port}`;
  if (process.env.RACE === '1') {
    const direct = omniUrl;
    proxy = require('../src/race').createRaceProxy({ target: () => direct, candidates: () => [], n: () => 0, log: () => {} });
    omniUrl = await proxy.listen(0);
  }
  const sk = require('../src/skills');
  sk.sync({ bundleDir: path.join(repo, 'skills'), targetDir: path.join(path.dirname(oc.CONFIG_FILE()), 'skills'), version: 'bench' });
  const lean = [...sk.bundled(path.join(repo, 'skills')).filter((n) => !/^(caveman|cavecrew)/.test(n) && n !== 'czek-method'), 'customize-opencode'];
  // jako main.js: cizí skills jen na ruční vyvolání se modelu nenabízejí (DENY=0 = bez toho, pro srovnání)
  const deny = process.env.DENY === '0' ? [] : (sk.manualOnly?.([path.join(home, '.claude', 'skills')]) || []).filter((n) => !sk.bundled(path.join(repo, 'skills')).includes(n));
  oc.writeConfig(0, [], { omniUrl, omniKey: 'test-key', pluginSrc, snapshotOff: true, onlyTiers: true, fullAuto: true, reviewer: true, caveman: true,
    cavemanSkill: path.join(repo, 'skills/caveman/SKILL.md'), methodSkill: path.join(repo, 'skills/czek-method/SKILL.md'), presets: true, skillsAllow: ALL ? null : lean, skillsDeny: deny });

  const port = 4400 + Math.floor(Math.random() * 400);
  const ocLog = [];
  const child = spawn(bin, ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => ocLog.push(String(d))); child.stderr.on('data', (d) => ocLog.push(String(d)));
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const get = async (p) => { try { return await (await fetch(u + p + q, { signal: AbortSignal.timeout(30000) })).json(); } catch { return null; } };
  try {
    for (let i = 0; i < 240; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    let ready = false;
    let offered = null;
    for (let i = 0; i < 90 && !ready; i++) { const r = await get('/config/providers'); offered = r?.providers?.map((p) => p.id + ': ' + Object.keys(p.models || {}).join(',')); const mm = r?.providers?.find((p) => p.id === 'opencode-omniroute')?.models?.['zdarma-max']; ready = !!mm; if (mm) m.limit = mm.limit; if (!ready) await sleep(1000); }
    if (!ready) throw new Error('OpenCode nenabídl zdarma-max\n' + JSON.stringify(offered) + '\n' + ocLog.slice(-10).join(''));
    const s = await (await fetch(u + '/session' + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    const t0 = Date.now();
    await fetch(u + `/session/${s.id}/prompt_async` + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: 'web-design', model: { providerID: 'opencode-omniroute', modelID: 'zdarma-max' }, parts: [{ type: 'text', text: 'Postav web podle souborů part01.css až part40.css.' }] }) });
    let idle = 0; let last = -1;
    while (Date.now() - t0 < 6 * 60000) {
      await sleep(1000);
      if (finished) break;
      if (m.compactions > 60) break; // smyčka komprese
      idle = m.calls === last ? idle + 1 : 0; last = m.calls;
      if (idle > 45) break;
    }
    const msgs = (await get(`/session/${s.id}/message`)) || [];
    m.skillsFailed = msgs.flatMap((x) => x.parts).filter((p) => p.type === 'tool' && p.tool === 'skill' && p.state?.status === 'error').length;
    const floor = m.floors.length ? Math.round(m.floors.reduce((a, c) => a + c, 0) / m.floors.length) : 0;
    const out = {
      label, allSkills: ALL, limit: m.limit, maxPromptTokens: m.max, done: finished, filesRead: `${m.filesRead}/${FILES}`, steps: m.steps, compactions: m.compactions,
      tokensSent: m.tokensSent, firstPromptTokens: m.firstPrompt, systemTokens: m.system, toolTokens: m.tools,
      floorAfterCompactionTokens: floor, roomBeforeCompactionTokens: floor ? 80000 - floor : null,
      filesPerCycle: m.perCycle, skillsAtStart: m.skillsFirst, skills: `${m.skillsAsked - m.skillsFailed}/${m.skillsAsked}`, seconds: Math.round((Date.now() - t0) / 1000),
      ...(proxy ? { localSummaries: proxy.stats.summaries || 0, localSummaryInContext: !!m.localSummaryInContext, localSummaryHasFiles: !!m.localSummaryHasFiles } : {}),
    };
    console.log(JSON.stringify(out));
    if (process.env.BENCH_OUT) fs.writeFileSync(process.env.BENCH_OUT, JSON.stringify(out, null, 1));
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close();
    proxy?.server.closeAllConnections?.(); proxy?.server.close();
    if (!process.env.KEEP) setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
    else console.log(base);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
