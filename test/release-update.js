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
  await assert.rejects(check('0.15.48', { fetchFn: api(403, {}) }), /GitHub API 403; web: stránka vydání 403/, 'rate limit + web down → error, not crash');

  // záloha přes web GitHubu (API v limitu 60/h na IP): tag z přesměrování, soubory + digest z expanded_assets, velikost z HEAD
  const { checkWeb, notesFromHtml, assetsFromHtml, REPO } = require('../src/releaseUpdate');
  const T = 'v0.15.60-alpha', D = `/${REPO}/releases/download/${T}/`;
  const pageHtml = `<html><div class="markdown-body tmp-my-3"><h2>Co je nového v 0.15.60</h2>\n<ul>\n<li><strong>Záloha &amp; web (<code>x</code>).</strong> text</li>\n<li><strong>Druhý:</strong> b</li>\n</ul>\n<h2>Kontrolní součty</h2><pre><code>${'b'.repeat(64)}  czek-ai-0.15.60-portable.exe\n</code></pre></div></html>`;
  const assetRow = (name, digest) => `<a href="${D}${name}" rel="nofollow">${name}</a>` + (digest ? `<clipboard-copy aria-label="Copy to clipboard digest for ${name}" type="button" value="sha256:${digest}"></clipboard-copy>` : '');
  const listHtml = (digest = sha) => assetRow('czek-ai-0.15.60-portable.exe') + assetRow('czek-ai-0.15.60-setup.exe', digest) + '<a href="/evil/repo/releases/download/v1/x-setup.exe">x</a><a href="https://evil.example/czek-ai-9-setup.exe">y</a>';
  const md = notesFromHtml(pageHtml);
  assert.deepStrictEqual(highlights(md), ['Záloha & web (x)', 'Druhý'], 'highlights from HTML notes');
  const as = assetsFromHtml(listHtml(), T);
  assert.deepStrictEqual(as.map((a) => [a.name, !!a.digest]), [['czek-ai-0.15.60-portable.exe', false], ['czek-ai-0.15.60-setup.exe', true]], 'only this repo’s assets');
  const seen = [];
  const web = ({ api = 403, page = 200, latestTo = `https://github.com/${REPO}/releases/tag/${T}`, list = listHtml(), len = body.length } = {}) => async (url, opt = {}) => {
    seen.push((opt.method || 'GET') + ' ' + url.replace('https://github.com', ''));
    if (url.includes('api.github.com')) return { ok: api === 200, status: api, json: async () => ({}) };
    if (url.endsWith('/releases/latest')) return { ok: page === 200, status: page, url: latestTo, text: async () => pageHtml };
    if (url.includes('/expanded_assets/')) return { ok: true, status: 200, text: async () => list };
    if (opt.method === 'HEAD') return { ok: true, status: 200, headers: new Map([['content-length', String(len)]]) };
    throw new Error('unexpected ' + url);
  };
  const w = await check('0.15.53', { fetchFn: web() });
  assert.deepStrictEqual([w.version, w.name, w.url, w.size, w.sha256, w.via, w.page], ['0.15.60', 'czek-ai-0.15.60-setup.exe', `https://github.com${D}czek-ai-0.15.60-setup.exe`, body.length, sha, 'web', `https://github.com/${REPO}/releases/tag/${T}`], 'API 403 → release from web');
  assert.strictEqual(w.highlights[0], 'Záloha & web (x)');
  assert.ok(seen.some((s) => s.startsWith('HEAD ')), 'size from HEAD');
  seen.length = 0;
  assert.strictEqual(await check('0.15.60', { fetchFn: web() }), null, 'same version via web → nothing');
  assert.ok(!seen.some((s) => s.startsWith('HEAD ')), 'no HEAD when nothing newer');
  const wp = await check('0.15.53', { fetchFn: web(), kind: 'portable' });
  assert.deepStrictEqual([wp.name, wp.sha256, wp.size], ['czek-ai-0.15.60-portable.exe', 'b'.repeat(64), undefined], 'portable: digest from notes, no download needed');
  await assert.rejects(check('0.15.53', { fetchFn: web({ list: listHtml(null) }) }), /bez SHA-256/, 'setup without digest → not downloaded');
  await assert.rejects(check('0.15.53', { fetchFn: web({ latestTo: 'https://github.com/x' }) }), /bez tagu/);
  await assert.rejects(check('0.15.53', { fetchFn: web({ len: 0 }) }), /velikost/);
  await assert.rejects(check('0.15.53', { fetchFn: async () => { throw new Error('ENOTFOUND'); } }), /ENOTFOUND; web: ENOTFOUND/, 'offline → one clear error');
  // web výsledek projde stažením s kontrolou velikosti + SHA-256
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-relupd-web-'));
  const f2 = await download(w, dir2, { fetchFn: async () => ({ ok: true, status: 200, arrayBuffer: async () => body }) });
  assert.ok(fs.readFileSync(f2).equals(body), 'web release downloads + verifies');
  fs.rmSync(dir2, { recursive: true, force: true });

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
  assert.ok(!fs.existsSync(file + '.part'), 'failed .part cleaned up');
  // streamované stažení (ReadableStream / async iterable): ověří za běhu, nenechá .part
  const streamDl = (chunks) => async () => ({ ok: true, status: 200, body: (async function* () { for (const c of chunks) yield c; })() });
  const sFile = await download(p, dir, { fetchFn: streamDl([body.subarray(0, 1000), body.subarray(1000)]) });
  assert.ok(fs.readFileSync(sFile).equals(body), 'streamed download matches byte-for-byte');
  fs.unlinkSync(sFile);
  await assert.rejects(download(p, dir, { fetchFn: streamDl([bad.subarray(0, 1000), bad.subarray(1000)]) }), /SHA-256/, 'streamed tampered rejected');
  assert.ok(!fs.existsSync(sFile) && !fs.existsSync(sFile + '.part'), 'streamed tampered leaves no file or .part');
  // disk během stahování odmítne zápis (plný, zamčený soubor): chyba, ne věčné čekání
  { fs.mkdirSync(sFile + '.part'); const pomalu = async () => ({ ok: true, status: 200, body: (async function* () { for (let i = 0; i < 20; i++) { yield Buffer.alloc(200000, 1); await new Promise((r) => setTimeout(r, 5)); } })() });
    let zbytek = null; const hlas = (e) => { zbytek = e; }; process.on('unhandledRejection', hlas); const jak = await Promise.race([download(p, dir, { fetchFn: pomalu }).then(() => 'staženo', (e) => e.code || e.message), new Promise((r) => setTimeout(r, 4000, 'visí'))]);
    await new Promise((r) => setTimeout(r, 50)); process.off('unhandledRejection', hlas); assert.match(jak, /EISDIR|EPERM|EACCES/, 'chyba disku: ' + jak); assert.strictEqual(zbytek, null, 'žádné nezachycené odmítnutí'); fs.rmSync(sFile + '.part', { recursive: true, force: true }); }
  assert.deepStrictEqual(installArgs(), ['/S', '--force-run']);

  if (process.env.CZEK_REMOTE_NET === '1') {
    const live = await check('0.0.1');
    assert.ok(live && /^\d+\.\d+\.\d+$/.test(live.version) && /-setup\.exe$/.test(live.name) && live.size > 1e7, 'live GitHub latest has setup.exe');
    console.log('živé GitHub API:', live.version, live.name, live.size, live.sha256 ? 'sha256 ' + live.sha256.slice(0, 12) : 'bez digestu');
    const lw = await checkWeb('0.0.1');
    assert.deepStrictEqual([lw.version, lw.name, lw.size, lw.sha256], [live.version, live.name, live.size, live.sha256], 'live web fallback = API');
    assert.ok(lw.highlights.length > 0, 'live web highlights');
    console.log('živý web GitHubu (záloha):', lw.version, lw.size, lw.sha256.slice(0, 12), lw.highlights.length, 'bodů');
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('release-update OK');
})().catch((e) => { console.error(e); process.exit(1); });
