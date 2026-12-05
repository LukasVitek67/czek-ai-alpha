'use strict';
// Skills stahované na pozadí (uživatel 2. 12.: „přidej další skilly jako taste skill“). taste-skill má ~36 MB
// (fotky, ikony, efekty) – do instalátoru se nevejde rozumně, tak ho czek-ai stáhne sama při prvním startu:
// tarball PŘIPNUTÉHO commitu z GitHubu (skills/remote.json → přesně ověřená verze, ne cokoli nového v repu),
// rozbalí systémovým tar (Windows 10+ i Linux ho mají) do <data>/skills-remote/<jméno>@<commit>, a odtud ho
// skills.sync nainstaluje do OpenCode jako ostatní. Bez sítě nic nespadne: skill prostě ještě není.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const REF = /^[0-9a-f]{40}$/;
const REPO = /^[\w.-]+\/[\w.-]+$/;

/** Seznam ze skills/remote.json (jen platné položky). */
function manifest(bundleDir) {
  let j;
  try { j = JSON.parse(fs.readFileSync(path.join(bundleDir, 'remote.json'), 'utf8')); } catch { return []; }
  return (Array.isArray(j?.skills) ? j.skills : []).filter((s) => s && NAME.test(s.name || '') && REF.test(s.ref || '') && REPO.test(s.repo || '')
    && typeof s.path === 'string' && !s.path.split(/[\\/]/).includes('..'));
}

const dirOf = (root, s) => path.join(root, `${s.name}@${s.ref.slice(0, 12)}`);
const ready = (root, s) => fs.existsSync(path.join(dirOf(root, s), 'SKILL.md'));

/** Stažené skills pro skills.sync: [{ name, dir, version }]. */
function extras(root, list) {
  return list.filter((s) => ready(root, s)).map((s) => ({ name: s.name, dir: dirOf(root, s), version: 'remote:' + s.ref }));
}

const run = (cmd, args, cwd, ms) => new Promise((resolve) => {
  let err = '';
  const p = spawn(cmd, args, { cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const t = setTimeout(() => { try { p.kill(); } catch {} }, ms);
  p.stderr.on('data', (d) => { err += d; if (err.length > 4000) err = err.slice(-4000); });
  p.on('error', (e) => { clearTimeout(t); resolve({ ok: false, err: e.message }); });
  p.on('close', (code) => { clearTimeout(t); resolve({ ok: code === 0, err: err.trim().split('\n').pop() || `exit ${code}` }); });
});
const tarBin = () => (process.platform === 'win32' && fs.existsSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'))
  ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar');

/**
 * Stáhne a rozbalí jeden skill (když ještě není). → { ok, name, skipped?, error?, ms }
 * @param {{ log?: Function, base?: string, timeoutMs?: number }} o  base = jiný server místo codeload.github.com (testy)
 */
async function ensure(root, s, o = {}) {
  const log = o.log || (() => {});
  const t0 = Date.now();
  if (ready(root, s)) return { ok: true, name: s.name, skipped: true, ms: 0 };
  fs.mkdirSync(root, { recursive: true });
  const work = fs.mkdtempSync(path.join(root, '.dl-'));
  try {
    const url = `${o.base || 'https://codeload.github.com'}/${s.repo}/tar.gz/${s.ref}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(o.timeoutMs || 10 * 60e3) });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
    const file = path.join(work, 'src.tar.gz');
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    const x = await run(tarBin(), ['-xzf', 'src.tar.gz'], work, o.timeoutMs || 10 * 60e3);
    if (!x.ok) throw new Error('tar: ' + x.err);
    const top = fs.readdirSync(work, { withFileTypes: true }).find((e) => e.isDirectory());
    if (!top) throw new Error('prázdný archiv');
    const src = path.join(work, top.name, ...s.path.split(/[\\/]/).filter(Boolean));
    if (!fs.existsSync(path.join(src, 'SKILL.md'))) throw new Error(`v archivu chybí ${s.path}/SKILL.md`);
    for (const f of ['LICENSE', 'LICENSE.md', 'LICENSE.txt']) { // licence z kořene repa ke skillu
      const lic = path.join(work, top.name, f);
      if (fs.existsSync(lic) && !fs.existsSync(path.join(src, f))) fs.copyFileSync(lic, path.join(src, f));
    }
    const dst = dirOf(root, s);
    fs.rmSync(dst, { recursive: true, force: true });
    fs.renameSync(src, dst);
    // starší verze téhož skillu pryč
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
      if (e.isDirectory() && e.name.startsWith(s.name + '@') && path.join(root, e.name) !== dst) fs.rmSync(path.join(root, e.name), { recursive: true, force: true });
    }
    log('[skills] stažen', s.name, s.ref.slice(0, 12), `${Date.now() - t0} ms`);
    return { ok: true, name: s.name, ms: Date.now() - t0 };
  } catch (e) {
    log('[skills] stažení selhalo', s.name, e.message);
    return { ok: false, name: s.name, error: e.message, ms: Date.now() - t0 };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function ensureAll(root, list, o = {}) {
  const out = [];
  for (const s of list) out.push(await ensure(root, s, o)); // po jednom (síť ve škole)
  return out;
}

module.exports = { manifest, dirOf, ready, extras, ensure, ensureAll, tarBin };
