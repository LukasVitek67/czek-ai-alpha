// Presety chatu na skutečném OpenCode (izolované XDG) + falešný model: preset je primární agent v konfiguraci, zpráva
// s agentem presetu dostane v systémovém promptu blok presetu (povinné skills + plán) a zároveň zůstane základní prompt
// i czek-method; další zpráva téže relace s agentem build už preset nemá; presets:false = žádní agenti ani blok.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode(); // JIT: pojistka proti spawn(null) – viz test/opencode-bin.js

const METHOD = path.join(__dirname, '..', 'skills', 'czek-method', 'SKILL.md');

async function run(env, proj, port, upPort, turns, calls = []) {
  const seen = []; // systémový prompt každého kroku agenta (dotazy s nástroji)
  const sessionHeaders = [];
  const toolNames = new Set();
  const observations = [];
  let step = 0;
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
      const j = JSON.parse(b);
      if (j.tools?.length) sessionHeaders.push(req.headers['x-czek-session']);
      for (const tool of j.tools || []) toolNames.add(tool.function?.name);
      if ((j.tools || []).length) seen.push(j.messages.filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n'));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      if (calls.length && j.tools?.length) {
        const lastResult = j.messages.findLast((m) => m.role === 'tool');
        if (lastResult) observations.push(typeof lastResult.content === 'string' ? lastResult.content : JSON.stringify(lastResult.content));
        if (step < calls.length) {
          const [name, args] = calls[step++];
          const tool_calls = [{ index: 0, id: 'verify-' + step, type: 'function', function: { name, arguments: JSON.stringify(args) } }];
          res.end(ch({ role: 'assistant', tool_calls }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
          return;
        }
      }
      res.end(ch({ role: 'assistant', content: 'OK' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(upPort, '127.0.0.1', r));
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const agents = await (await fetch(u + '/agent' + q)).json().catch(() => []);
    const s = await post('/session', {});
    const per = [];
    for (const agent of turns) {
      const before = seen.length;
      await post(`/session/${s.id}/message`, { agent, model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'udělej mi jednoduchou stránku' }] });
      per.push({ agent, sys: seen.slice(before) });
    }
    return { per, agents: Array.isArray(agents) ? agents : [], toolNames, observations, sessionHeaders, sid: s.id };
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close();
    await new Promise((r) => setTimeout(r, 800));
  }
}

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-preset-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_CLAUDE_SKILLS: x('claude-skills') });
  delete env.OPENCODE_CONFIG_DIR;
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME;
  delete process.env.OPENCODE_CONFIG_DIR;
  const proj = x('proj');
  env.PWD = proj;
  const oc = process.env.CZEK_PACKAGED_ASAR
    ? require(path.join(process.env.CZEK_PACKAGED_ASAR, 'src/opencode.js')) : require('../src/opencode');
  const upPort = 46000 + Math.floor(Math.random() * 1000);
  const wd = oc.presetsData('en').find((p) => p.id === 'web-design');
  const exercisedPreset = oc.presetsData('en').find((p) => p.id === (process.env.CZEK_TEST_PRESET || 'web-design'));
  const skillsRoot = process.env.CZEK_PACKAGED_SKILLS || path.join(__dirname, '..', 'skills');
  const remote = require('../src/remoteSkills');
  const cached = process.env.CZEK_TEST_REMOTE_SKILLS
    ? new Map(remote.extras(process.env.CZEK_TEST_REMOTE_SKILLS, remote.manifest(skillsRoot)).map((item) => [item.name, item.dir]))
    : new Map();
  const skillFile = (name) => path.join(cached.get(name) || path.join(skillsRoot, name), 'SKILL.md');
  const exercisedSkills = exercisedPreset.skills.filter((name) => fs.existsSync(skillFile(name)));
  assert.ok(wd?.plan, 'plán src/presets/web-design.md existuje');
  try {
    oc.writeConfig(upPort, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false, caveman: false, method: true, methodSkill: METHOD, ...(process.env.CZEK_PRESET_EXERCISE === '1' ? { skillsAllow: exercisedSkills } : {}) });
    const cfg = JSON.parse(fs.readFileSync(oc.CONFIG_FILE(), 'utf8'));
    assert.ok(cfg.agent?.['web-design']?.mode === 'primary', 'agent web-design v konfiguraci');
    assert.ok(fs.existsSync(path.join(oc.GUARD_DIR(), 'presets.json')), 'presets.json pro guard');
    fs.writeFileSync(path.join(oc.GUARD_DIR(), 'output-rules.json'), JSON.stringify({ '*': 'GLOBAL_RULE_85', 'web-design': 'WEB_RULE_85' }));
    if (process.env.CZEK_PRESET_EXERCISE === '1') {
      const configured = JSON.parse(fs.readFileSync(path.join(oc.GUARD_DIR(), 'presets.json'), 'utf8')).agents[exercisedPreset.agent].skills;
      assert.deepStrictEqual(configured, exercisedSkills);
      for (const name of configured) {
        const dir = path.join(env.XDG_CONFIG_HOME, 'opencode', 'skills', name);
        fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(skillFile(name), path.join(dir, 'SKILL.md'));
      }
      fs.writeFileSync(path.join(proj, 'sample.css'), '@media (min-width: 600px) { .card { padding: 18px; } }\n');
      const actual = await run(env, proj, require('./opencode-bin').freePort(), upPort, [exercisedPreset.agent], [
        ['bash', { command: 'echo preset-shell-ok', description: 'Check the shell is available' }],
        ['write', { filePath: path.join(proj, 'preset.txt'), content: 'preset write ok\n' }],
        ['css_inspect', { file: 'sample.css', page: 1 }],
        ['css_find', { file: 'sample.css', property: 'padding', page: 1 }],
        ['css_conditions', { file: 'sample.css', page: 1 }],
      ]);
      assert.equal(actual.observations.length, 5);
      assert.match(actual.observations[0], /preset-shell-ok/);
      assert.equal(fs.readFileSync(path.join(proj, 'preset.txt'), 'utf8'), 'preset write ok\n');
      for (const sys of actual.per[0].sys) {
        for (const name of configured) {
          assert.ok(sys.includes('- `' + name + '`: '), `Expected a pointer to the skill ${name}`);
        }
      }
      assert.match(actual.observations.at(-3), /CSS-MAP 1[\s\S]*padding: 18px/);
      assert.match(actual.observations.at(-2), /CSS-DECLARATIONS 1[\s\S]*padding: 18px/);
      assert.match(actual.observations.at(-1), /CSS-CONDITIONS 1[\s\S]*min-width: 600px/);
      console.log(`${exercisedPreset.id}: ${configured.length}/${exercisedPreset.skills.length} skill docs before first tool, shell + write + 3 CSS tools OK; initial system prompt ${actual.per[0].sys[0].length} chars`);
      return;
    }
    const on = await run(env, proj, require('./opencode-bin').freePort(), upPort, ['web-design', 'web-design', 'build']);
    assert.ok(['css_inspect', 'css_find', 'css_conditions', 'photos'].every((name) => on.toolNames.has(name)), 'OpenCode advertises the CSS tools');
    assert.ok(on.agents.some((a) => a.name === 'web-design' && a.mode === 'primary'), 'OpenCode zná primárního agenta web-design');
    assert.ok(on.sessionHeaders.length && on.sessionHeaders.every(id => id === on.sid), 'routing header matches the chat');
    const [first, second, plain] = on.per;
    assert.ok(first.sys.length >= 1 && second.sys.length >= 1 && plain.sys.length >= 1, `kroky agenta zachycené: ${on.per.map((t) => t.sys.length)}`);
    for (const sys of plain.sys) {
      assert.match(sys, /GLOBAL_RULE_85/);
      assert.doesNotMatch(sys, /WEB_RULE_85/);
    }
    for (const [i, t] of [first, second].entries()) {
      for (const sys of t.sys) {
        assert.match(sys, /czek-ai preset: Web design/, `zpráva ${i + 1}: blok presetu`);
        assert.match(sys, /GLOBAL_RULE_85\s+WEB_RULE_85/);
        for (const rule of ['CSS coaching v11', 'one pixel below', 'minmax(0, 1fr)', 'overflow-wrap: anywhere', ':focus-visible']) {
          assert.ok(sys.includes(rule), 'Web design coaching missing: ' + rule);
        }
        assert.ok(wd.skills.every((n) => sys.includes('- `' + n + '`: ') || /unavailable in the installed library: ([^\n]*)/.exec(sys)?.[1].includes(n)), `zpráva ${i + 1}: každý skill presetu je v nabídce, nebo mezi nenainstalovanými`);
        assert.match(sys, /## Plan/, `zpráva ${i + 1}: plán postupu`);
        assert.match(sys, /How you work \(always on\)/, `zpráva ${i + 1}: czek-method zůstává`);
        assert.ok(sys.indexOf('How you work (always on)') < sys.indexOf('czek-ai preset:'), `zpráva ${i + 1}: preset je přidaný za czek-method`);
      }
    }
    for (const sys of plain.sys) assert.ok(!/czek-ai preset:/.test(sys), 'agent build: bez presetu');
    // kombinace presetů: rozepsaný chat s přidaným presetem (pending) → obě sady plánů v promptu, primární vyhrává
    const other = oc.presetsData('en').find((p) => p.id === 'backend' && p.plan);
    assert.ok(other, 'preset backend existuje');
    oc.writeConfig(upPort, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false, caveman: false, method: true, methodSkill: METHOD, extrasState: { sessions: {}, pending: { extras: [other.agent], at: Date.now() } } });
    const combo = await run(env, proj, require('./opencode-bin').freePort(), upPort, ['web-design', 'web-design']);
    for (const [i, t] of combo.per.entries()) {
      assert.ok(t.sys.length >= 1, 'kombinace: krok agenta zachycen');
      for (const sys of t.sys) {
        assert.match(sys, /czek-ai preset: Web design/, `kombinace, zpráva ${i + 1}: primární`);
        assert.ok(sys.includes(`czek-ai combined preset: ${other.nameEn}`), `kombinace, zpráva ${i + 1}: přidaný preset`);
        assert.match(sys, /"Web design" playbook wins/, `kombinace, zpráva ${i + 1}: priorita`);
        assert.ok(sys.indexOf('czek-ai combined preset:') > sys.indexOf('czek-ai preset:'), 'přidaný za primárním');
      }
    }
    for (const sys of [...first.sys, ...second.sys]) assert.ok(!sys.includes('combined preset'), 'bez výběru žádná kombinace');
    // vypnuto: žádní agenti presetů ani blok
    oc.writeConfig(upPort + 1, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false, caveman: false, method: true, methodSkill: METHOD, presets: false });
    const cfg2 = JSON.parse(fs.readFileSync(oc.CONFIG_FILE(), 'utf8'));
    assert.ok(!cfg2.agent?.['web-design'] && !fs.existsSync(path.join(oc.GUARD_DIR(), 'presets.json')), 'presets:false = bez agentů a dat');
    const len = (t) => t.sys[0]?.length || 0;
    console.log(`oc-preset OK (kombinace Web design + backend v promptu; agent web-design v OpenCode, preset ve ${first.sys.length + second.sys.length} krocích za základním promptem, build bez presetu, vypnutí čisté; prompt ${len(plain)} → ${len(first)} znaků s presetem)`);
  } finally {
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
