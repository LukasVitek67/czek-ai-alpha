// REA (src/rea.js): příkaz `rea` v PATH agenta. Systémový Node 24.12 nestačí (rea-agents chce ^24.22.1) → czek-ai zajistí vhodný Node
// a balíček při prvním použití. Test bez sítě: falešný installNode (vrací aktuální node, ale „starý“ ověřuje findNode), falešný balíček
// rea-agents; proxy závodu /czek/rea/ensure; skutečný shim (shim.cjs) spuštěný jako agent (env CZEK_REA_URL).
//   node test/rea.js            (CZEK_REA_NET=1: i skutečné stažení Node 24.22.1 a rea-agents, ~380 MB)
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { spawnSync, spawn } = require('child_process');
const run = (args, env) => new Promise((res) => { const c = spawn(process.execPath, args, { env, windowsHide: true }); let out = ''; let err = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); c.on('exit', (code) => res({ status: code, stdout: out, stderr: err })); }); // async: proxy běží v tomhle procesu
const R = require('../src/rea');
const { createRaceProxy } = require('../src/race');

for (const [v, e] of [['v24.12.0', false], ['v24.22.1', true], ['v24.30.0', true], ['v22.23.3', false], ['v22.23.4', true], ['v26.12.0', false], ['v26.12.1', true], ['v27.0.0', true], ['v25.9.0', false], ['v20.0.0', false], ['', false]])
  assert.strictEqual(R.nodeOk(v), e, 'nodeOk ' + v);

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-rea-'));
  const pkg = path.join(R.dirOf(data), 'node_modules', 'rea-agents');
  const mk = () => { fs.mkdirSync(path.join(pkg, 'scripts'), { recursive: true }); fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'rea-agents', version: R.VERSION })); fs.writeFileSync(path.join(pkg, 'scripts', 'rea.mjs'), 'console.log(process.argv.slice(2).length ? "rea args: " + process.argv.slice(2).join(" ") : "7.0.0"); process.exitCode = Number(process.env.REA_EXIT || 0);\n'); };
  let installs = 0; let npmRuns = 0;
  const sysNode = R.findNode(null); // na tomhle PC (Node 24.12) null; jinde (Node ≥ 24.22.1) vhodný systémový
  const mgr = R.createManager({ dataDir: data, nodeLocalDir: () => path.join(data, 'node'),
    installNode: async () => { installs++; await new Promise((r) => setTimeout(r, 400)); mk(); return process.execPath; }, // „stažení“ Node vytvoří i falešný balíček (npm install se přeskočí, ready())
    npmCliFor: () => { npmRuns++; return null; }, log: () => {} });
  // 1) nic nainstalováno → ensure bez čekání spustí instalaci na pozadí a hned hlásí „installing“; s čekáním doběhne
  assert.strictEqual(R.ready(data), false);
  const first = await mgr.ensure({ waitMs: 0 });
  assert.strictEqual(first.state, 'installing');
  const second = await mgr.ensure({ waitMs: 20000 });
  if (sysNode) { assert.strictEqual(installs, 0, 'vhodný systémový Node se použije bez stahování'); }
  else assert.strictEqual(installs, 1, 'Node se stahuje jednou (souběžná volání sdílí instalaci)');
  // bez vhodného Node a bez balíčku: falešný installNode balíček dodal → ready; jinak (vhodný systémový Node) balíček chybí → npm
  if (!sysNode) { assert.strictEqual(second.state, 'ready', JSON.stringify(second)); assert.ok(second.script.endsWith('rea.mjs')); }
  else { mk(); }
  const again = await mgr.ensure({ waitMs: 5000 });
  assert.strictEqual(again.state, 'ready', JSON.stringify(again)); assert.ok(fs.existsSync(again.node) || again.node === 'node', again.node);

  // 2) proxy /czek/rea/ensure + skutečný shim jako agent
  const proxy = createRaceProxy({ target: () => null, candidates: () => [], n: () => 0, graceMs: 100, rea: mgr });
  const url = await proxy.listen(0);
  const j = await (await fetch(url + '/czek/rea/ensure?wait=2')).json();
  assert.strictEqual(j.state, 'ready'); assert.ok(j.script.endsWith('rea.mjs'));
  const bin = R.writeShim(data);
  for (const f of ['shim.cjs', 'rea', 'rea.cmd']) assert.ok(fs.existsSync(path.join(bin, f)), f);
  const env = { ...process.env, CZEK_REA_URL: url + '/czek/rea' };
  let r = await run([path.join(bin, 'shim.cjs'), 'analyze', 'x.exe'], env);
  assert.strictEqual(r.status, 0, r.stderr); assert.match(r.stdout, /rea args: analyze x\.exe/);
  r = await run([path.join(bin, 'shim.cjs')], { ...env, REA_EXIT: '3' });
  assert.strictEqual(r.status, 3, 'návratový kód REA se předá');
  r = await run([path.join(bin, 'shim.cjs'), 'x'], { ...process.env, CZEK_REA_URL: '' });
  assert.strictEqual(r.status, 2); assert.match(r.stderr, /mimo czek-ai/);
  // 3) PATH appky dostane složku s příkazem
  const e2 = { PATH: 'C:\\x' }; R.applyEnv(data, e2); assert.ok(e2.PATH.startsWith(bin + path.delimiter));
  proxy.close();
  // 4) chyba instalace se hlásí (shim: kód 1), další volání zkusí znovu
  const bad = R.createManager({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'zd-rea2-')), nodeLocalDir: () => path.join(data, 'nodeX'), installNode: async () => { throw new Error('síť nejede'); }, npmCliFor: () => null, log: () => {} });
  if (!R.findNode(null)) { const b1 = await bad.ensure({ waitMs: 5000 }); assert.strictEqual(b1.state, 'error'); assert.match(b1.msg, /síť nejede/); }
  fs.rmSync(data, { recursive: true, force: true });

  if (process.env.CZEK_REA_NET === '1') { // skutečné stažení: Node 24.22.1 (ověřený součet) + rea-agents
    const inst = require('../src/installer'); const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-rea3-'));
    const m = R.createManager({ dataDir: d2, nodeLocalDir: () => path.join(d2, 'node'), installNode: (o) => inst.installNode(o), npmCliFor: inst.npmCliFor, log: (...a) => console.log('  ', ...a) });
    const t0 = Date.now(); let s = await m.ensure({ waitMs: 0 });
    while (s.state === 'installing' && Date.now() - t0 < 15 * 60000) s = await m.ensure({ waitMs: 5000 });
    assert.strictEqual(s.state, 'ready', JSON.stringify(s));
    const o = spawnSync(s.node, [s.script, '--help'], { encoding: 'utf8' }); assert.ok(/rea/i.test(o.stdout + o.stderr), (o.stdout + o.stderr).slice(0, 200));
    console.log(`  skutečná instalace OK za ${Math.round((Date.now() - t0) / 1000)} s (Node ${R.nodeOk(spawnSync(s.node, ['-v'], { encoding: 'utf8' }).stdout) ? 'vyhovuje' : '?'})`);
    fs.rmSync(d2, { recursive: true, force: true });
  }
  console.log('rea OK (verze Node, instalace jednou na pozadí, ensure přes proxy, shim předá argumenty i kód, chyba se hlásí)');
})().catch((e) => { console.error(e); process.exit(1); });
