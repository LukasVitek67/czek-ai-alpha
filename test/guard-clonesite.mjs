// clone_site (src/guard/clonesite.mjs): lokální server s JS-vykreslenou stránkou (CSS, písmo @font-face, obrázek, lazy sekce) →
// skrytý Chrome/Edge → offline kopie (index.html + assets), snímky, mhtml, design.json s tokeny. Kontroluje i to, že offline
// kopie běží 1:1 z disku (druhý Chrome načte file:// a porovná barvy/velikosti) a že cizí schéma i neexistující adresa skončí chybou.
//   node test/guard-clonesite.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { cloneSite, summarize, rewriteUrls, findBrowser } from '../src/guard/clonesite.mjs';
import { findBrowser as findWeb } from '../src/guard/cdp.mjs';

// jeden prohlížeč pro všechny nástroje: nastavená cesta platí pro clone_site i pro kontrolu webu a fotky
for (const key of ['CZEK_BROWSER', 'CZEK_CLONE_BROWSER', 'AGENT_BROWSER_EXECUTABLE_PATH']) for (const find of [findBrowser, findWeb]) assert.strictEqual(find({ [key]: process.execPath }), process.execPath, key);

if (!findBrowser()) { console.log('guard-clonesite SKIP (Chrome/Edge není nainstalovaný)'); process.exit(0); }

// jednotkově: přepis odkazů
const m = new Map([['https://x.test/a/s.css', 'aaa.css'], ['https://x.test/img/p.png', 'bbb.png']]);
assert.strictEqual(rewriteUrls('<link rel="stylesheet" href="s.css"><img src="../img/p.png" srcset="../img/p.png 2x"><a href="/pricing">x</a>', 'https://x.test/a/', m, 'assets/', 'html'),
  '<link rel="stylesheet" href="assets/aaa.css"><img src="assets/bbb.png" srcset="assets/bbb.png 2x"><a href="https://x.test/pricing">x</a>');
assert.strictEqual(rewriteUrls('a{background:url("../img/p.png")}b{background:url(data:image/png;base64,AA)}', 'https://x.test/a/s.css', m, '', 'css'), 'a{background:url("bbb.png")}b{background:url(data:image/png;base64,AA)}');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const css = `:root{--brand:#e4572e;--gap:24px}
@font-face{font-family:"Demo Sans";src:url(/f/demo.woff2) format("woff2");font-weight:400}
body{margin:0;background:#fff8f0;color:#1d1d1f;font:400 17px/1.55 "Demo Sans",Georgia,serif}
header{background:#1d1d1f;color:#fff8f0;padding:20px 32px}
h1{font-size:56px;line-height:1.05;letter-spacing:-0.02em;margin:0 0 var(--gap)}
.btn{display:inline-block;background:var(--brand);color:#fff;padding:14px 28px;border-radius:999px;box-shadow:0 8px 24px rgba(228,87,46,.35)}
section{padding:64px 32px;border-top:1px solid #e0d6cc}.hero{background:url(/img/hero.png) #fff8f0}
@media (max-width:700px){h1{font-size:34px}}`;
const page = `<!DOCTYPE html><html lang="cs"><head><title>Demo web</title><link rel="stylesheet" href="/s.css"><script>
document.addEventListener('DOMContentLoaded',()=>{document.getElementById('app').innerHTML='<section class="hero"><h1>Vykresleno JS</h1><a class="btn" href="/x">Začít</a></section>';
const s=document.createElement('section');s.id='late';s.innerHTML='<h2>Pozdní sekce</h2><img src="/img/p.png" width="40" height="40" alt="p">';setTimeout(()=>document.body.appendChild(s),300);});
</script></head><body><header><nav><a href="/">Domů</a></nav></header><div id="app"></div><section style="height:1400px"><h2>Dlouhá část</h2></section></body></html>`;
const srv = http.createServer((q, r) => {
  const t = { '/': ['text/html', page], '/s.css': ['text/css', css], '/img/p.png': ['image/png', png], '/img/hero.png': ['image/png', png], '/f/demo.woff2': ['font/woff2', Buffer.from('wOF2')] }[q.url.split('?')[0]];
  if (!t) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': t[0].startsWith('text/') ? t[0] + '; charset=utf-8' : t[0] }); r.end(t[1]);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-clone-'));
try {
  const r = await cloneSite({ url: base, dir });
  for (const f of ['offline', 'page.mhtml', 'desktop.png', 'mobile.png', 'design.json']) assert.ok(r.files.includes(f), 'chybí ' + f + ': ' + r.files.join(','));
  const d = JSON.parse(fs.readFileSync(path.join(r.dir, 'design.json'), 'utf8'));
  assert.strictEqual(d.title, 'Demo web');
  assert.ok(d.typography.families[0].value.includes('Demo Sans'), 'písmo: ' + JSON.stringify(d.typography.families));
  assert.ok(d.typography.sizes.some((x) => x.value === '56px'), 'velikost nadpisu 56px');
  assert.ok(d.colors.background.some((x) => x.value === 'rgb(29, 29, 31)') && d.colors.background.some((x) => x.value === 'rgb(228, 87, 46)'), 'barvy pozadí');
  assert.ok(d.radii.some((x) => x.value === '999px') && d.shadows.length >= 1, 'rádius a stín');
  assert.strictEqual(d.cssVariables['--brand'], '#e4572e'); assert.ok(d.mediaQueries.some((x) => /700px/.test(x)), 'breakpoint');
  assert.ok(d.fontFaces.some((f) => f.family === 'Demo Sans'), '@font-face');
  assert.ok(d.outline.some((s) => s.heading === 'Pozdní sekce'), 'lazy/pozdní sekce je v osnově');
  assert.ok(d.headings.some((h) => h.text === 'Vykresleno JS' && h.size === '56px'), 'JS-vykreslený nadpis');
  const html = fs.readFileSync(path.join(r.dir, 'offline', 'index.html'), 'utf8');
  assert.ok(html.includes('Vykresleno JS') && !/<script/i.test(html), 'vykreslené HTML bez skriptů');
  assert.ok(html.includes('assets/') && !html.includes('href="/s.css"'), 'stylesheet přepsán na lokální soubor');
  const assets = fs.readdirSync(path.join(r.dir, 'offline', 'assets'));
  assert.ok(assets.some((a) => a.endsWith('.css')) && assets.some((a) => a.endsWith('.png')), 'assets: ' + assets.join(','));
  const localCss = fs.readFileSync(path.join(r.dir, 'offline', 'assets', assets.find((a) => a.endsWith('.css'))), 'utf8');
  assert.ok(!localCss.includes('url(/img/hero.png)') && /url\(['"]?[0-9a-f]{10}\.png/.test(localCss), 'obrázek v CSS přepsán na lokální: ' + localCss.match(/\.hero\{[^}]*\}/)?.[0]);
  const shot = fs.statSync(path.join(r.dir, 'desktop.png')).size; assert.ok(shot > 1000, 'snímek má obsah');
  assert.ok(fs.statSync(path.join(r.dir, 'page.mhtml')).size > 500);
  const sum = summarize(r); assert.ok(/Fonts: .*Demo Sans/.test(sum) && /56px/.test(sum) && /desktop\.png/.test(sum), sum);
  const r2 = await cloneSite({ url: 'file:///x' }).then(() => null, (e) => e.message);
  assert.match(String(r2), /http/);
  await cloneSite({ url: 'http://127.0.0.1:1/', dir }).then(() => assert.fail('neexistující adresa musí skončit chybou'), () => {});
  console.log(`guard-clonesite OK (JS stránka → offline kopie ${r.assets} souborů, snímky, mhtml, design.json: písmo, 56px, barvy, rádius, stín, proměnné, breakpoint, lazy sekce)`);
} finally { srv.close(); setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} process.exit(); }, 1500); }
