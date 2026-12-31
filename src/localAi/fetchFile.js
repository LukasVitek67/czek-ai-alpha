'use strict';
// Velké stahování na disk: naváže tam, kde přestalo, umí se zastavit, hlásí průběh a na konci ověří SHA-256.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

async function sha256(file, signal) {
  const h = crypto.createHash('sha256');
  for await (const c of fs.createReadStream(file, { highWaterMark: 4 << 20, signal })) h.update(c);
  return h.digest('hex');
}

const sizeOf = (f) => { try { return fs.statSync(f).size; } catch { return -1; } };

/**
 * @param {{url, size, sha256}} item @param {string} file cíl
 * @param {{ signal?, onProgress?: (bytes) => void, onCheck?: () => void, fetchFn?, stallMs?, retries?, waitMs? }} o
 * Hotový soubor (sedí velikost a vedle leží .ok) se znovu neověřuje: SHA-256 u 20 GB trvá minutu.
 */
async function fetchFile(item, file, o = {}) {
  const { signal, onProgress = () => {}, fetchFn = fetch, stallMs = 60000, retries = 8, waitMs = 2000 } = o, part = file + '.part', mark = file + '.ok';
  if (sizeOf(file) === item.size && fs.existsSync(mark)) { onProgress(item.size); return file; }
  await fsp.mkdir(path.dirname(file), { recursive: true });
  if (sizeOf(file) === item.size && !fs.existsSync(part)) await fsp.rename(file, part);
  if (sizeOf(part) > item.size) await fsp.rm(part, { force: true });
  let bad = 0;
  while (sizeOf(part) < item.size) {
    signal?.throwIfAborted();
    const from = Math.max(0, sizeOf(part)), stall = new AbortController(); let timer;
    const beat = () => { clearTimeout(timer); timer = setTimeout(() => stall.abort(new Error('stahování se zastavilo')), stallMs); };
    try {
      beat();
      const r = await fetchFn(item.url, { headers: { 'user-agent': 'czek-ai', ...(from ? { range: `bytes=${from}-` } : {}) }, signal: AbortSignal.any([stall.signal, ...(signal ? [signal] : [])]) });
      if (!r.ok) throw Object.assign(new Error(`server odpověděl ${r.status}`), { fatal: [401, 403, 404, 410].includes(r.status) });
      const resume = from > 0 && r.status === 206; let at = resume ? from : 0;
      const out = await fsp.open(part, resume ? 'a' : 'w');
      try { for await (const c of r.body) { beat(); await out.write(c); at += c.length; bad = 0; onProgress(at); if (at > item.size) throw new Error('soubor je větší, než má být'); } } finally { await out.close(); }
    } catch (e) {
      if (signal?.aborted) throw signal.reason;
      if (e.fatal || e.code === 'ENOSPC' || ++bad > retries) throw e.code === 'ENOSPC' ? Object.assign(new Error('na disku došlo místo'), { code: 'ENOSPC' }) : e;
      await new Promise((res) => setTimeout(res, Math.min(waitMs * bad, 15000)));
    } finally { clearTimeout(timer); }
  }
  o.onCheck?.();
  if (item.sha256 && await sha256(part, signal) !== item.sha256) { await fsp.rm(part, { force: true }); throw new Error('stažený soubor je poškozený, stáhni ho znovu'); }
  await fsp.rename(part, file); await fsp.writeFile(mark, item.sha256 || '');
  return file;
}

module.exports = { fetchFile, sha256 };
