// FigCraft pro plátno (src/figcraft.js): stažení zipu, kontrola SHA-256 (špatný součet = nic se nepoužije), rozbalení,
// server (index s ?control, wasm jako application/wasm, cesta mimo složku zakázaná, špatný token). Lokální falešný
// server; CZEK_FIGCRAFT_NET=1 navíc stáhne skutečné vydání z GitHubu (~13 MB) a ověří připnutý součet.
//   node test/figcraft.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const fc = require('../src/figcraft');

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-figcraft-')));
  try {
    // falešné „vydání“: zip se složkou figcraft-web-x/index.html + app.wasm
    const src = path.join(base, 'src', 'figcraft-web-x');
    fs.mkdirSync(src, { recursive: true });
    fs.writeFileSync(path.join(src, 'index.html'), '<!doctype html><title>FigCraft</title>');
    fs.writeFileSync(path.join(src, 'app_bg.wasm'), Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]));
    const zip = path.join(base, 'web.zip');
    if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', path.join(base, 'src'), 'figcraft-web-x']);
    else execFileSync('zip', ['-qr', zip, 'figcraft-web-x'], { cwd: path.join(base, 'src') });
    const sum = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
    const srv = http.createServer((req, res) => { res.writeHead(200); res.end(fs.readFileSync(zip)); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${srv.address().port}/web.zip`;
    const root = path.join(base, 'root');
    const bad = await fc.ensureWeb(root, { url, sha256: '0'.repeat(64) });
    assert.ok(!bad.ok && /kontrolní součet nesedí/.test(bad.error) && !fc.ready(root), 'špatný součet = nepoužito');
    const ok = await fc.ensureWeb(root, { url, sha256: sum });
    assert.ok(ok.ok && fc.ready(root), JSON.stringify(ok));
    assert.deepStrictEqual(fs.readdirSync(root), [fc.VERSION], 'jen složka verze, žádné dočasné');
    assert.ok((await fc.ensureWeb(root, { url, sha256: sum })).skipped, 'podruhé nic nestahuje');
    srv.close();
    // server plátna
    const calls = [];
    const s = fc.createServer({ webRoot: () => fc.webDir(root), api: async (a, b) => { calls.push(a); return { text: 'ok ' + a }; } });
    await s.listen(0);
    assert.match(s.appUrl('Lukáš'), /\/fc\/[0-9a-f]+\/index\.html\?control&author=Luk%C3%A1%C5%A1$/);
    let r = await fetch(s.appUrl());
    assert.ok(r.ok && /FigCraft/.test(await r.text()));
    r = await fetch(s.appBase() + 'app_bg.wasm');
    assert.strictEqual(r.headers.get('content-type'), 'application/wasm');
    assert.strictEqual((await fetch(s.appBase() + '..%2F..%2Fsecret')).status, 403, 'mimo složku zakázáno');
    assert.strictEqual((await fetch(s.appBase().replace(s.token, 'a'.repeat(36)) + 'index.html')).status, 404, 'špatný token');
    const j = await (await fetch(s.apiUrl() + '/status', { method: 'POST', body: JSON.stringify({ dir: base }) })).json();
    assert.deepStrictEqual(j, { text: 'ok status' });
    assert.match((await (await fetch(s.apiUrl() + '/status', { method: 'POST', body: '{}' })).json()).error, /dir/);
    await s.close();
    if (process.env.CZEK_FIGCRAFT_NET === '1') {
      const real = await fc.ensureWeb(path.join(base, 'net'), { log: console.log });
      assert.ok(real.ok, real.error);
      assert.ok(fs.existsSync(path.join(real.dir, 'LICENSE-MIT')) && fs.readdirSync(real.dir).some((n) => n.endsWith('_bg.wasm')), 'skutečné vydání rozbalené');
      console.log(`skutečné stažení FigCraft ${fc.VERSION}: ${(real.ms / 1000).toFixed(1)} s, součet sedí`);
    }
    console.log('figcraft OK (stažení, SHA-256, rozbalení, bez opakování, server: ?control, wasm MIME, mimo složku 403, token, API)');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
