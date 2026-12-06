// Automatická aktualizace nainstalované verze (src/releaseUpdate.js): výběr vydání z GitHub API, stažení setup.exe
// s kontrolou velikosti a SHA-256, vadný soubor smazán, platný se znovu nestahuje. CZEK_REMOTE_NET=1 = i skutečné GitHub API.
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pickRelease, check, download, installArgs } = require('../src/releaseUpdate');

const body = Buffer.from('MZ fake installer ' + 'x'.repeat(5000));
const sha = crypto.createHash('sha256').update(body).digest('hex');
const rel = (tag, extra = {}) => ({
  tag_name: tag, draft: false, prerelease: false,
  assets: [
    { name: `czek-ai-${tag.replace(/^v|-alpha$/g, '')}-portable.exe`, browser_download_url: 'https://x/portable', size: 1 },
    { name: `czek-ai-${tag.replace(/^v|-alpha$/g, '')}-setup.exe`, browser_download_url: 'https://x/setup', size: body.length, digest: 'sha256:' + sha },
  ],
  ...extra,
});

(async () => {
  // výběr
  const p = pickRelease(rel('v0.15.49-alpha'), '0.15.48');
  assert.deepStrictEqual(p && [p.version, p.name, p.sha256], ['0.15.49', 'czek-ai-0.15.49-setup.exe', sha], 'newer setup picked');
  assert.strictEqual(pickRelease(rel('v0.15.48-alpha'), '0.15.48'), null, 'same version → nothing');
  assert.strictEqual(pickRelease(rel('v0.15.9-alpha'), '0.15.48'), null, 'older (semver, not string) → nothing');
  assert.strictEqual(pickRelease(rel('v0.16.0-alpha', { draft: true }), '0.15.48'), null, 'draft ignored');
  assert.strictEqual(pickRelease({ tag_name: 'v0.16.0', assets: [] }, '0.15.48'), null, 'no setup asset → nothing');
  assert.strictEqual(pickRelease(rel('v0.16.0', { assets: [{ name: 'czek-ai-0.16.0-setup.exe', browser_download_url: 'u', size: 3 }] }), '0.15.48').sha256, null, 'missing digest tolerated');
  // hlavní body pro kartu v appce: jen „- **…**“ z oddílu „Co je nového“, bez tečky/dvojtečky, max 4, CRLF ok
  const { highlights } = require('../src/releaseUpdate');
  assert.deepStrictEqual(highlights('## Co je nového v 1.0\r\n\r\n- **Rychlejší start.** text\r\n  - **podbod** ne\r\n- **Karta:** v okně\r\n- obyčejný bod\r\n\r\n## Stažení\r\n- **soubor.exe** ne'), ['Rychlejší start', 'Karta']);
  assert.deepStrictEqual(highlights('- **mimo oddíl**'), []);
  assert.deepStrictEqual(highlights(null), []);
  assert.strictEqual(highlights('## Co je nového\n' + Array.from({ length: 6 }, (_, i) => `- **Bod ${i}**`).join('\n')).length, 4);
  assert.strictEqual(pickRelease(rel('v0.15.50-alpha', { body: '## Co je nového\n- **Code Mode.** x' }), '0.15.49').highlights[0], 'Code Mode');
  // druh sestavení: přenosná exe / Linux jen upozorní (stránka vydání); vydání bez souboru pro druh se přeskočí
  const pp = pickRelease(rel('v0.15.50-alpha', { html_url: 'https://github.com/LukasVitek67/czek-ai-alpha/releases/tag/v0.15.50-alpha' }), '0.15.49', 'portable');
  assert.deepStrictEqual([pp.version, pp.name, pp.page], ['0.15.50', 'czek-ai-0.15.50-portable.exe', 'https://github.com/LukasVitek67/czek-ai-alpha/releases/tag/v0.15.50-alpha'], 'portable picked with page');
  assert.strictEqual(pickRelease(rel('v0.15.50-alpha'), '0.15.49', 'linux'), null, 'Windows-only release → nothing for Linux');
  assert.strictEqual(pickRelease(rel('v0.15.50', { assets: [{ name: 'czek-ai-0.15.50-linux-x86_64.AppImage', browser_download_url: 'u', size: 1 }] }), '0.15.49', 'linux').version, '0.15.50', 'Linux AppImage');
  assert.strictEqual(pickRelease(rel('v0.15.50', { html_url: 'https://evil.example/x' }), '0.15.49').page, 'https://github.com/LukasVitek67/czek-ai-alpha/releases/latest', 'only github.com pages opened');

  // check přes falešné fetch
  const api = (status, json) => async (url) => { assert.ok(url.includes('/releases/latest')); return { ok: status === 200, status, json: async () => json }; };
  assert.strictEqual((await check('0.15.48', { fetchFn: api(200, rel('v0.15.50-alpha')) })).version, '0.15.50');
  await assert.rejects(check('0.15.48', { fetchFn: api(403, {}) }), /GitHub API 403/, 'rate limit → error, not crash');

  // stažení
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-relupd-'));
  fs.writeFileSync(path.join(dir, 'czek-ai-0.15.40-setup.exe'), 'old');
  let calls = 0;
  const dl = (buf) => async () => { calls++; return { ok: true, status: 200, arrayBuffer: async () => buf }; };
  const file = await download(p, dir, { fetchFn: dl(body) });
  assert.ok(fs.readFileSync(file).equals(body), 'file written');
  assert.ok(!fs.existsSync(path.join(dir, 'czek-ai-0.15.40-setup.exe')), 'old installer removed');
  await download(p, dir, { fetchFn: dl(body) });
  assert.strictEqual(calls, 1, 'valid file reused, no second download');
  fs.unlinkSync(file);
  const bad = Buffer.from(body); bad[10] ^= 1;
  await assert.rejects(download(p, dir, { fetchFn: dl(bad) }), /SHA-256/, 'tampered (same size) rejected');
  assert.ok(!fs.existsSync(file), 'tampered file deleted');
  await assert.rejects(download(p, dir, { fetchFn: dl(body.subarray(5)) }), /velikost/, 'truncated rejected');
  assert.deepStrictEqual(installArgs(), ['/S', '--force-run']);

  if (process.env.CZEK_REMOTE_NET === '1') {
    const live = await check('0.0.1');
    assert.ok(live && /^\d+\.\d+\.\d+$/.test(live.version) && /-setup\.exe$/.test(live.name) && live.size > 1e7, 'live GitHub latest has setup.exe');
    console.log('živé GitHub API:', live.version, live.name, live.size, live.sha256 ? 'sha256 ' + live.sha256.slice(0, 12) : 'bez digestu');
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('release-update OK');
})().catch((e) => { console.error(e); process.exit(1); });
