// Příkaz programu s předplatným, který sahá na soubory mimo složku projektu. U vlastního nástroje bash se na to OpenCode ptá samo (shell.ts, seznam
// FILES), u kroku Claude Code, Codexu a Antigravity vidělo jen „příkaz“ a povolilo ho bez dotazu, i když pod polem stálo „Ptát se na oprávnění“
// (2. 1. 2027, první úplný záznam skutečného běhu). Dočasná složka a pracovní složky programů dotaz nepotřebují.
import os from 'node:os'; import path from 'node:path'; import fs from 'node:fs';
const FILES = new Set('cd chdir pushd push-location set-location sl rm cp mv mkdir touch chmod chown cat get-content gc set-content sc add-content ac copy-item ci move-item mi remove-item ri new-item ni rename-item rni out-file copy del dir erase md move rd ren rename rmdir type tee ln install shred truncate unlink'.split(' '));
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };
/** Slova příkazu s ohledem na uvozovky; oddělovače ; | & a nový řádek začínají nový příkaz. → [[slovo, …], …] */
function parts(cmd) {
  const out = [[]]; let w = null, q = ''; const end = () => { if (w !== null) out.at(-1).push(w); w = null; };
  for (let i = 0; i < cmd.length; i++) { const c = cmd[i]; if (q) { if (c === q) q = ''; else w += c; continue; } if (c === '"' || c === "'") { q = c; w ??= ''; continue; }
    if (/[;|&\n(){}]/.test(c)) { end(); if (out.at(-1).length) out.push([]); continue; } if (c === '>') { end(); while (cmd[i + 1] === '>') i++; out.at(-1).push('>'); continue; } if (/\s/.test(c)) { end(); continue; } w = (w ?? '') + c; } end(); return out.filter((l) => l.length);
}
function place(word, dir, home) {
  let p = word.replace(/^-{1,2}[\w-]+[=:]/, '').replace(/^(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)(?=[\\/]|$)/i, () => home); if (/[$%*?]/.test(p.replace(/[\\/][^\\/]*[*?][^\\/]*$/, ''))) return ''; // proměnnou neznáme
  if (process.platform === 'win32') p = p.replace(/^\/([a-z])(?=\/|$)/i, (_, d) => d.toUpperCase() + ':'); if (!p || /^[a-z][\w+.-]+:\/\//i.test(p)) return ''; return path.isAbsolute(p) || /^\.\.(?:[\\/]|$)/.test(p) ? path.resolve(dir, p) : '';
}
/** První soubor nebo složka mimo projekt, na kterou příkaz sahá, nebo ''. */
export function outsidePath(command, dir, { home = os.homedir(), tmp = os.tmpdir() } = {}) {
  if (!command || !dir) return ''; const roots = [dir, real(dir), tmp, real(tmp), '/tmp', '/dev', path.join(home, '.gemini', 'antigravity-cli'), path.join(home, '.codex', 'tmp')].map((x) => path.resolve(x)), inside = (p) => roots.some((r) => { const x = path.relative(r, p); return !x || (!x.startsWith('..') && !path.isAbsolute(x)); }); let cwd = dir;
  for (const l of parts(String(command))) {
    const at = l.findIndex((w) => !/^(?:sudo|command|time|env|\w+=.*)$/.test(w)), name = path.basename(String(l[at] || '').replace(/\\/g, '/')).replace(/\.exe$/i, '').toLowerCase(), check = [];
    if (FILES.has(name)) check.push(...l.slice(at + 1).filter((w) => w !== '>')); l.forEach((w, i) => { if (w === '>' && l[i + 1]) check.push(l[i + 1]); });
    for (const w of check) { const p = place(w, cwd, home); if (p && !inside(p) && !/^nul$/i.test(path.basename(p))) return p; }
    if (/^(?:cd|chdir|pushd|push-location|set-location|sl)$/.test(name)) { const t = l[at + 1]; if (t && !/[$%]/.test(t)) cwd = path.resolve(cwd, t); } // další relativní cesty platí odsud
  }
  return '';
}
