// `npm install <balíček>` ve složce bez package.json hledá projekt směrem nahoru a skončí tam, kde první package.json nebo node_modules najde. Kdo ho má
// v domovské složce (stačí jeden takový omyl), tomu se pak instaluje do ní: 2. 1. 2027 takhle skončily docx a pptxgenjs v C:\Users\<jméno> místo
// v projektu a na cizím počítači projekt nejde. Složka proto dostane vlastní package.json, stejně jako by ho npm založilo na čistém počítači.
// Zasáhne jen tehdy, když by instalace šla do domovské složky, nad ni nebo do jejích hlavních podsložek. CZEK_STRAY_INSTALL=0 vypne.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { segments, HOME_DIRS } from './widedelete.mjs';
const INSTALL = /^(?:\w+=\S*\s+)*(npm|pnpm|yarn|bun)(?:\.cmd|\.exe)?\s+(?:install|i|add|in|ins|isntall)\b/i, OWN = /\s(?:-g|--global|--location[= ]global|--prefix|-C|--cwd|--dir)(?=[\s=]|$)/, INIT = /^(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:init|create)\b|package\.json/i;
const low = (p) => (process.platform === 'win32' ? p.toLowerCase() : p), same = (a, b) => low(path.resolve(a)) === low(path.resolve(b)), has = (d, n) => fs.existsSync(path.join(d, n));
/** Kam by npm z téhle složky instalovalo (složka sama, když nahoře nic není). */
function prefixOf(dir) { for (let d = dir; ; d = path.dirname(d)) { if (has(d, 'package.json') || has(d, 'node_modules')) return d; if (path.dirname(d) === d) return dir; } }
/** Patří složka uživateli celá (domov, nad ním, Dokumenty, Plocha, Temp…), ne jednomu projektu? */
function shared(dir, home) { const r = path.relative(dir, home); return !r || (!r.startsWith('..') && !path.isAbsolute(r)) || HOME_DIRS.some((d) => same(dir, path.join(home, d))) || same(dir, os.tmpdir()) || same(dir, path.join(home, 'AppData', 'Local', 'Temp')); }
/** { dir, to } = složka projektu a kam by se instalovalo, nebo null. */
export function strayInstall(command, { cwd = process.cwd(), home = os.homedir() } = {}) {
  if (process.env.CZEK_STRAY_INSTALL === '0' || typeof command !== 'string' || !/\b(?:npm|pnpm|yarn|bun)\b/i.test(command)) return null; let dir = path.resolve(cwd);
  for (const s of segments(command)) {
    const cd = /^cd\s+(?:\/d\s+)?(?:"([^"]+)"|'([^']+)'|(\S+))\s*$/.exec(s); if (cd) { const to = (cd[1] || cd[2] || cd[3]).replace(/^\/([a-z])(?=\/|$)/i, process.platform === 'win32' ? '$1:/' : '/$1').replace(/^~(?=\/|$)/, home.replace(/\\/g, '/')); if (/[$%`*]/.test(to)) return null; dir = path.resolve(dir, to); continue; }
    if (INIT.test(s)) return null; if (!INSTALL.test(s) || OWN.test(s)) continue; let real = dir; try { real = fs.realpathSync.native(dir); } catch { return null; }
    if (shared(real, home)) return null; const to = prefixOf(real); return !same(to, real) && shared(to, home) ? { dir: real, to } : null;
  }
  return null;
}
/** Založí v projektu package.json a vrátí větu pro model. */
export function keepHere({ dir, to }) {
  const name = path.basename(dir).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[._-]+|[._-]+$/g, '') || 'projekt'; fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', private: true }, null, 2) + '\n', { flag: 'wx' });
  return `czek-guard: this folder had no package.json, so the packages would have gone to ${to.replace(/\\/g, '/')} (the nearest folder above that has one), not into the project. It created package.json in ${dir.replace(/\\/g, '/')} first. If the packages were only a one-time tool, delete package.json, package-lock.json and node_modules when you are done.`;
}
