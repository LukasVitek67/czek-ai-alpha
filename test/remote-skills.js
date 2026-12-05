// Skills stahované na pozadí (src/remoteSkills.js, skills/remote.json): tarball připnutého commitu → systémový tar →
// <root>/<jméno>@<commit>, licence z kořene repa, druhé volání nic nestahuje, starší verze pryč, chyba sítě nespadne.
// Lokální falešný „codeload“ server; CZEK_REMOTE_NET=1 navíc stáhne skutečný taste-skill z GitHubu (~36 MB).
//   node test/remote-skills.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const rs = require('../src/remoteSkills');

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-rskills-')));
  try {
    // repo v archivu: <top>/LICENSE, <top>/skills/demo/SKILL.md + assets
    const top = path.join(base, 'src', 'demo-abc');
    fs.mkdirSync(path.join(top, 'skills', 'demo', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(top, 'LICENSE'), 'MIT');
    fs.writeFileSync(path.join(top, 'skills', 'demo', 'SKILL.md'), '---\nname: demo-skill\ndescription: x\n---\nbody');
    fs.writeFileSync(path.join(top, 'skills', 'demo', 'assets', 'a.css'), 'a{}');
    execFileSync(rs.tarBin(), ['-czf', path.join(base, 'demo.tar.gz'), '-C', path.join(base, 'src'), 'demo-abc']);
    const hits = [];
    const srv = http.createServer((req, res) => { hits.push(req.url); if (req.url.endsWith('/' + 'a'.repeat(40))) { res.writeHead(200); res.end(fs.readFileSync(path.join(base, 'demo.tar.gz'))); } else { res.writeHead(404); res.end(); } });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const baseUrl = `http://127.0.0.1:${srv.address().port}`;
    const root = path.join(base, 'remote');
    const s = { name: 'demo-skill', repo: 'x/demo', ref: 'a'.repeat(40), path: 'skills/demo' };
    fs.mkdirSync(path.join(root, 'demo-skill@bbbbbbbbbbbb'), { recursive: true }); // stará verze
    let r = await rs.ensure(root, s, { base: baseUrl });
    assert.ok(r.ok && !r.skipped, JSON.stringify(r));
    const dir = rs.dirOf(root, s);
    assert.ok(fs.existsSync(path.join(dir, 'SKILL.md')) && fs.existsSync(path.join(dir, 'assets', 'a.css')), 'skill rozbalen');
    assert.strictEqual(fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8'), 'MIT', 'licence z kořene repa');
    assert.ok(!fs.existsSync(path.join(root, 'demo-skill@bbbbbbbbbbbb')), 'starší verze pryč');
    assert.deepStrictEqual(fs.readdirSync(root), ['demo-skill@aaaaaaaaaaaa'], 'žádné dočasné složky');
    r = await rs.ensure(root, s, { base: baseUrl });
    assert.ok(r.skipped && hits.length === 1, 'podruhé nic nestahuje');
    assert.deepStrictEqual(rs.extras(root, [s]), [{ name: 'demo-skill', dir, version: 'remote:' + s.ref }]);
    const bad = await rs.ensure(root, { ...s, name: 'jiny', ref: 'c'.repeat(40) }, { base: baseUrl });
    assert.ok(!bad.ok && /HTTP 404/.test(bad.error), 'chyba sítě = výsledek, ne pád');
    const noPath = await rs.ensure(root, { ...s, name: 'jiny2', path: 'skills/neni' }, { base: baseUrl });
    assert.ok(!noPath.ok && /chybí skills\/neni\/SKILL\.md/.test(noPath.error));
    srv.close();
    // manifest v repu: připnutý commit, platné položky
    const man = rs.manifest(path.join(__dirname, '..', 'skills'));
    assert.ok(man.length >= 1 && man.every((m) => /^[0-9a-f]{40}$/.test(m.ref)), 'remote.json s připnutými commity');
    if (process.env.CZEK_REMOTE_NET === '1') {
      const t = man.find((m) => m.name === 'design-taste-frontend');
      const rr = await rs.ensure(path.join(base, 'net'), t, { log: console.log });
      assert.ok(rr.ok, rr.error);
      const d = rs.dirOf(path.join(base, 'net'), t);
      assert.match(fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8'), /^---\r?\nname: design-taste-frontend/);
      assert.ok(fs.existsSync(path.join(d, 'scripts', 'gate.mjs')) && fs.existsSync(path.join(d, 'LICENSE')), 'skripty a licence');
      console.log(`skutečné stažení taste-skill: ${(rr.ms / 1000).toFixed(1)} s`);
    }
    console.log('remote-skills OK (stažení + rozbalení, licence, bez opakování, stará verze pryč, chyby jako výsledek, manifest připnutý)');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
