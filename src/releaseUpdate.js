// Automatická aktualizace nainstalované czek-ai (instalátor czek-ai-X.Y.Z-setup.exe). Do 0.15.48 se nainstalovaná
// verze neaktualizovala vůbec (app:update vracel null) – 5. 12. běžela 0.15.46, na GitHubu už 0.15.48.
// Appka se podívá na poslední vydání veřejného repa, novější setup.exe stáhne na pozadí, ověří velikost a SHA-256
// (digest z GitHub API) a lišta nabídne restart; instalátor pak běží tiše (/S) a appku sám znovu spustí (--force-run).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { cmp } = require('./upgrade');

const REPO = 'LukasVitek67/czek-ai-alpha';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;

/** Z odpovědi GitHub API (releases/latest) novější vydání než `current` se setup.exe, jinak null. */
function pickRelease(rel, current) {
  if (!rel || rel.draft || rel.prerelease) return null;
  const m = /^v?(\d+\.\d+\.\d+)/.exec(String(rel.tag_name || ''));
  if (!m || cmp(m[1], current) <= 0) return null;
  const a = (rel.assets || []).find((x) => /-setup\.exe$/i.test(x.name || ''));
  if (!a || !a.browser_download_url) return null;
  const sha = /^sha256:([0-9a-f]{64})$/i.exec(a.digest || '');
  return { version: m[1], name: a.name, url: a.browser_download_url, size: a.size, sha256: sha ? sha[1].toLowerCase() : null };
}

async function check(current, { fetchFn = fetch } = {}) {
  const r = await fetchFn(API, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'czek-ai' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`GitHub API ${r.status}`);
  return pickRelease(await r.json(), current);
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

module.exports = { REPO, API, pickRelease, check, download, installArgs, sha256File };
