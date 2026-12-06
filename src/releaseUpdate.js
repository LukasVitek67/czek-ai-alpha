// Automatická aktualizace nainstalované czek-ai (instalátor czek-ai-X.Y.Z-setup.exe). Do 0.15.48 se nainstalovaná
// verze neaktualizovala vůbec (app:update vracel null) – 5. 12. běžela 0.15.46, na GitHubu už 0.15.48.
// Appka se podívá na poslední vydání veřejného repa, novější setup.exe stáhne na pozadí, ověří velikost a SHA-256
// (digest z GitHub API) a karta v okně nabídne restart; instalátor pak běží tiše (/S) a appku sám znovu spustí (--force-run).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { cmp } = require('./upgrade');

const REPO = 'LukasVitek67/czek-ai-alpha';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;

// Druh sestavení → soubor ve vydání: setup = nainstalovaná (stáhne a nainstaluje sama), portable a linux jen upozorní
// a otevřou stránku vydání (vydání bez souboru pro tento druh se přeskočí – Linux se staví zvlášť a může chybět).
const ASSET = { setup: /-setup\.exe$/i, portable: /-portable\.exe$/i, linux: /\.(AppImage|deb|tar\.gz)$/i };

/** Z odpovědi GitHub API (releases/latest) novější vydání než `current` se souborem pro `kind`, jinak null. */
function pickRelease(rel, current, kind = 'setup') {
  if (!rel || rel.draft || rel.prerelease) return null;
  const m = /^v?(\d+\.\d+\.\d+)/.exec(String(rel.tag_name || ''));
  if (!m || cmp(m[1], current) <= 0) return null;
  const a = (rel.assets || []).find((x) => (ASSET[kind] || ASSET.setup).test(x.name || ''));
  if (!a || !a.browser_download_url) return null;
  const sha = /^sha256:([0-9a-f]{64})$/i.exec(a.digest || '');
  const page = /^https:\/\/github\.com\//.test(rel.html_url || '') ? rel.html_url : `https://github.com/${REPO}/releases/latest`;
  return { version: m[1], name: a.name, url: a.browser_download_url, size: a.size, sha256: sha ? sha[1].toLowerCase() : null, page, highlights: highlights(rel.body) };
}

/** Hlavní body z poznámek k vydání (řádky „- **Nadpis.** …“ v oddílu „Co je nového“) pro kartu v appce, max 4. */
function highlights(body) {
  const text = String(body || '').replace(/\r\n/g, '\n');
  const start = text.search(/^##\s+(Co je nového|What's new)/im);
  const sec = start < 0 ? '' : text.slice(start).split(/\n##\s/)[0];
  return [...sec.matchAll(/^- \*\*(.+?)\*\*/gm)]
    .map((m) => m[1].replace(/[.:]\s*$/, '').replace(/[`*_]/g, '').trim())
    .filter(Boolean).slice(0, 4)
    .map((x) => (x.length > 90 ? x.slice(0, 89) + '…' : x));
}

async function check(current, { fetchFn = fetch, kind = 'setup', api = process.env.CZEK_UPDATE_API || API, web = process.env.CZEK_UPDATE_WEB || WEB } = {}) {
  let apiErr;
  try {
    const r = await fetchFn(api, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'czek-ai' }, signal: AbortSignal.timeout(15000) });
    if (r.ok) return pickRelease(await r.json(), current, kind);
    apiErr = new Error(`GitHub API ${r.status}`);
  } catch (e) { apiErr = e; }
  // API bez přihlášení má limit 60 dotazů/h na IP – třída za jednou NAT ho vyčerpá (403). Záloha: webové stránky
  // vydání, které tenhle limit nemají (tag z přesměrování, soubory + SHA-256 ze seznamu souborů, velikost z HEAD).
  try { return await checkWeb(current, { fetchFn, kind, web }); } catch (e) { throw new Error(`${apiErr.message}; web: ${e.message}`); }
}

// ---- záloha přes web GitHubu ----
const WEB = 'https://github.com';
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

/** Poznámky k vydání z HTML stránky vydání zpět do podoby Markdownu, kterou čte highlights(). */
function notesFromHtml(html) {
  const i = String(html || '').indexOf('class="markdown-body');
  if (i < 0) return '';
  return decode(html.slice(i, i + 200000)
    .replace(/<h2[^>]*>/gi, '\n## ').replace(/<li[^>]*>/gi, '\n- ').replace(/<\/?strong>/gi, '**')
    .replace(/<[^>]+>/g, ''));
}

/** Soubory vydání ze seznamu expanded_assets: jméno, odkaz (jen do tohoto repa) a digest SHA-256, pokud ho GitHub ukáže. */
function assetsFromHtml(html, tag, web = WEB) {
  const prefix = `/${REPO}/releases/download/${tag}/`;
  const digests = {};
  for (const m of String(html || '').matchAll(/digest for ([^"]+)"[^>]*?value="sha256:([0-9a-f]{64})"/gi)) digests[decode(m[1])] = m[2].toLowerCase();
  const out = [];
  for (const m of String(html || '').matchAll(/href="([^"]+)"/g)) {
    const href = decode(m[1]);
    if (!href.startsWith(prefix)) continue;
    const name = decodeURIComponent(href.slice(prefix.length));
    if (!name || name.includes('/') || out.some((a) => a.name === name)) continue;
    out.push({ name, browser_download_url: web + href, digest: digests[name] ? 'sha256:' + digests[name] : undefined });
  }
  return out;
}

async function checkWeb(current, { fetchFn = fetch, kind = 'setup', web = WEB } = {}) {
  const get = (url, method = 'GET') => fetchFn(url, { method, headers: { 'user-agent': 'czek-ai' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
  const page = await get(`${web}/${REPO}/releases/latest`);
  if (!page.ok) throw new Error(`stránka vydání ${page.status}`);
  const tag = /\/releases\/tag\/([^/?#]+)$/.exec(page.url || '');
  if (!tag) throw new Error('přesměrování bez tagu');
  const t = decodeURIComponent(tag[1]);
  const html = await page.text();
  const list = await get(`${web}/${REPO}/releases/expanded_assets/${encodeURIComponent(t)}`);
  if (!list.ok) throw new Error(`seznam souborů ${list.status}`);
  const assets = assetsFromHtml(await list.text(), t, web);
  // SHA-256 i z poznámek („<sha>  <soubor>“), kdyby seznam souborů digest neukázal
  const notes = notesFromHtml(html);
  for (const a of assets) if (!a.digest) { const m = new RegExp(`([0-9a-f]{64})\\s+${a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').exec(notes); if (m) a.digest = 'sha256:' + m[1].toLowerCase(); }
  const rel = pickRelease({ tag_name: t, html_url: `https://github.com/${REPO}/releases/tag/${t}`, body: notes, assets }, current, kind);
  if (!rel || kind !== 'setup') return rel;
  if (!rel.sha256) throw new Error('bez SHA-256 – instalátor se nestáhne');
  const head = await get(rel.url, 'HEAD');
  const size = Number(head.headers && head.headers.get('content-length'));
  if (!head.ok || !(size > 0)) throw new Error(`velikost instalátoru ${head.status}`);
  return { ...rel, size, via: 'web' };
}

const sha256File = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const valid = (file, rel) => {
  try { return fs.statSync(file).size === rel.size && (!rel.sha256 || sha256File(file) === rel.sha256); } catch { return false; }
};

/** Stáhne setup.exe do `dir` (už stažený a platný použije znovu), vrátí cestu; vadný soubor smaže a hodí chybu. */
async function download(rel, dir, { fetchFn = fetch } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, path.basename(rel.name));
  if (valid(file, rel)) return file;
  const r = await fetchFn(rel.url, { headers: { 'user-agent': 'czek-ai' }, signal: AbortSignal.timeout(15 * 60000) });
  if (!r.ok) throw new Error(`stažení ${r.status}`);
  const part = file + '.part';
  fs.writeFileSync(part, Buffer.from(await r.arrayBuffer()));
  fs.renameSync(part, file);
  if (!valid(file, rel)) { try { fs.unlinkSync(file); } catch {} throw new Error('stažený instalátor nesedí (velikost/SHA-256)'); }
  // staré instalátory pryč
  for (const f of fs.readdirSync(dir)) if (f !== path.basename(file) && /-setup\.exe(\.part)?$/i.test(f)) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
  return file;
}

/** Argumenty tiché instalace electron-builder NSIS: bez oken, po instalaci appku spustí. */
const installArgs = () => ['/S', '--force-run'];

module.exports = { REPO, API, WEB, ASSET, pickRelease, highlights, check, checkWeb, notesFromHtml, assetsFromHtml, download, installArgs, sha256File };
