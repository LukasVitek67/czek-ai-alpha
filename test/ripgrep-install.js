// ensureRipgrep (src/installer.js): na Linuxu x64 doplní rg do XDG_CACHE_HOME/opencode/bin, kde ho najde guard
// (findRg v src/guard/search.mjs). Bez sítě: archiv servíruje lokální server; špatný součet se nepoužije;
// rg už v PATH/bin → nic se nestahuje. CZEK_RG_NET=1 = skutečné stažení z GitHubu.
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { spawnSync } = require('child_process');
const { ensureRipgrep, rgPaths, RG } = require('../src/installer');

(async () => {
  if (process.platform !== 'linux' || process.arch !== 'x64') { console.log('ripgrep-install SKIP (jen Linux x64)'); return; }
  const tmp = (t) => fs.mkdtempSync(path.join(os.tmpdir(), t));
  const env = (cache) => ({ PATH: '', XDG_DATA_HOME: tmp('rgd-'), XDG_CACHE_HOME: cache });
  const { findRg } = await import('../src/guard/search.mjs');

  // falešný archiv se skriptem, který se hlásí jako ripgrep RG.version
  const src = tmp('rgsrc-'); const inner = `ripgrep-${RG.version}-x86_64-unknown-linux-musl`;
  fs.mkdirSync(path.join(src, inner));
  fs.writeFileSync(path.join(src, inner, 'rg'), `#!/bin/sh\necho "ripgrep ${RG.version} (fake)"\n`, { mode: 0o755 });
  const tgz = path.join(src, 'rg.tar.gz');
  assert.equal(spawnSync('tar', ['-czf', tgz, '-C', src, inner]).status, 0);
  const buf = fs.readFileSync(tgz); const sum = crypto.createHash('sha256').update(buf).digest('hex');
  let hits = 0;
  const srv = http.createServer((q, r) => { hits++; r.end(buf); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/rg.tar.gz`;

  // 1) chybí → stáhne, ověří, rg spustitelný tam, kde ho najde guard
  const cache = tmp('rgc-'); const e1 = env(cache);
  const p = await ensureRipgrep({ env: e1, url, sha256: sum });
  assert.equal(p, path.join(cache, 'opencode', 'bin', 'rg'));
  assert.ok(spawnSync(p, ['--version'], { encoding: 'utf8' }).stdout.startsWith('ripgrep ' + RG.version));
  const saved = { PATH: process.env.PATH, d: process.env.XDG_DATA_HOME, c: process.env.XDG_CACHE_HOME };
  Object.assign(process.env, e1);
  assert.equal(findRg(), p, 'guard findRg najde doplněný rg');
  process.env.PATH = saved.PATH; process.env.XDG_DATA_HOME = saved.d ?? ''; process.env.XDG_CACHE_HOME = saved.c ?? '';
  if (saved.d === undefined) delete process.env.XDG_DATA_HOME; if (saved.c === undefined) delete process.env.XDG_CACHE_HOME;

  // 2) už je → bez stahování
  const before = hits;
  assert.equal(await ensureRipgrep({ env: e1, url, sha256: sum }), p);
  assert.equal(hits, before, 'podruhé nic nestahuje');

  // 3) špatný součet → chyba, nic na disku
  const cache3 = tmp('rgc-');
  await assert.rejects(ensureRipgrep({ env: env(cache3), url, sha256: '0'.repeat(64) }), /kontrolní součet/);
  assert.equal(rgPaths(env(cache3)).found, null);
  srv.close();

  // 4) volitelně skutečné stažení
  if (process.env.CZEK_RG_NET === '1') {
    const c4 = tmp('rgc-'); const t0 = Date.now();
    const r = await ensureRipgrep({ env: env(c4) });
    console.log('skutečné stažení:', r, Date.now() - t0, 'ms', spawnSync(r, ['--version'], { encoding: 'utf8' }).stdout.split('\n')[0]);
  }
  console.log('ripgrep-install OK (stažení + součet + nalezení guardem, podruhé bez sítě, špatný součet odmítnut)');
})().catch((e) => { console.error(e); process.exit(1); });
