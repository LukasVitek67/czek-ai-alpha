// Rekurzivní mazání celé domovské nebo systémové složky, disku nebo složky nad projektem. V plném automatickém režimu
// ho dřív nic nezastavilo; slabší model ho pošle omylem třeba jako `cd ~ && rm -rf *` nebo `rm -rf "$DIR"/*` s prázdnou
// proměnnou. Příkaz se neprovede a model dostane, co má udělat místo toho. Podsložky (projekt, Temp, node_modules) projdou.
// CZEK_WIDEDELETE=0 vypne.
import os from 'node:os';
import path from 'node:path';

const ANY = /\brm\b|\brmdir\b|\brd\b|\bdel\b|\berase\b|\bri\b|remove-item|rmtree|rmsync|\brimraf\b|-delete\b|\bformat(?:\.com)?\s|diskpart|clear-disk|mkfs|\bdd\b/i;
export const HOME_DIRS = ['Desktop', 'Plocha', 'Documents', 'Dokumenty', 'Downloads', 'Pictures', 'Music', 'Videos', 'OneDrive', 'AppData', 'AppData/Local', 'AppData/Roaming', 'AppData/LocalLow', '.ssh', '.config', '.local', '.local/share'];
const DELETE_ASK = /\b(?:sma[zž]|vyma[zž]|odstran|zlikviduj|vy[cč]ist|delete|remove|wipe|erase|clean)/i;

/** Rozdělí příkaz na části (&&, ;, |, nový řádek) mimo uvozovky; tělo heredocu vynechá. */
export function segments(command) {
  const text = command.replace(/<<-?\s*(["']?)(\w+)\1[^\n]*\n[\s\S]*?(?:\n\s*\2(?=\s|$)|$)/g, '\n');
  const out = ['']; let q = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === q) q = ''; out[out.length - 1] += c; continue; }
    if (c === '"' || c === "'") { q = c; out[out.length - 1] += c; continue; }
    if (/[;&|\n]/.test(c)) { if (out.at(-1).trim()) out.push(''); continue; }
    out[out.length - 1] += c;
  }
  return out.map((s) => s.trim().replace(/^[({]\s*|\s*[)}]$/g, '')).filter(Boolean);
}
const words = (s) => [...s.matchAll(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g)].map((m) => ({ raw: m[0], text: m[0].replace(/["']/g, ''), literal: /^'/.test(m[0]) }));

/** Cesta tak, jak ji uvidí shell: ~, $HOME, %USERPROFILE%, /c/…, prázdné proměnné. null = nejde poznat. */
function expand(w, { home, env, known }) {
  let t = w.text, lost = false;
  if (!w.literal) t = t.replace(/%(\w+)%|\$env:(\w+)|\$\{?(\w+)\}?/gi, (_, a, b, c) => {
    const n = a || b || c, v = n.toUpperCase() === 'HOME' ? home : env[n] ?? env[n.toUpperCase()];
    if (v == null && known.has(n)) lost = true;
    return v ?? '';
  });
  return lost ? null : t.replace(/^~(?=$|[\\/])/, home);
}

/**
 * Co by příkaz nenávratně smazal: popis cíle, nebo ''. dir = složka projektu, said = poslední zpráva uživatele.
 */
export function wideDelete(command, { dir = process.cwd(), home = os.homedir(), env = process.env, said = '', win = process.platform === 'win32' } = {}) {
  if (process.env.CZEK_WIDEDELETE === '0') return '';
  const text = String(command || ''); if (!ANY.test(text) || text.length > 20000) return '';
  const P = win ? path.win32 : path.posix;
  const norm = (p) => { const x = P.normalize(win ? p.replace(/\//g, '\\') : p).replace(win ? /\\+$/ : /(?<=.)\/+$/, ''); return win ? x.toLowerCase() : x; };
  const abs = (p, cwd) => {
    let t = p.trim(); if (!t) return null;
    if (win) { t = t.replace(/^\/(?:cygdrive\/)?([a-z])(?=\/|$)/i, '$1:/'); if (/^\/\*?$/.test(t)) return 'root'; if (/^\//.test(t)) return null; } // jiné /cesty patří Git Bash (Temp)
    t = t.replace(/[\\/]\.?\*(?:\.\*)?$/, '/').replace(/^\.?\*(?:\.\*)?$/, '.'); // „složka/*“ = celý obsah složky
    if (win && /^[a-z]:[\\/]*$/i.test(t)) return 'root';
    return norm(P.resolve(cwd, t));
  };
  const H = norm(home), D = norm(dir), drive = win ? (env.SystemDrive || 'C:') : '';
  const system = win ? [env.SystemRoot || `${drive}\\Windows`, env.ProgramFiles || `${drive}\\Program Files`, env['ProgramFiles(x86)'] || `${drive}\\Program Files (x86)`, env.ProgramData || `${drive}\\ProgramData`]
    : ['/etc', '/usr', '/bin', '/sbin', '/lib', '/var', '/boot', '/opt', '/System', '/Library', '/Applications'];
  const danger = (t) => {
    if (t === null) return '';
    if (t === 'root' || t === '/' || (win && /^[a-z]:$/.test(t))) return 'the whole disk';
    const inside = (a, b) => a === b || a.startsWith(b + P.sep);
    if (system.some((s, i) => (win && i === 0 ? inside(t, norm(s)) : t === norm(s)))) return `the system folder ${t}`;
    if (t === H || inside(H, t)) return `the user's home folder ${t}`;
    if (HOME_DIRS.some((n) => t === norm(P.join(home, n)))) return `the user's folder ${t}`;
    if (t !== D && inside(D, t)) return `${t}, the folder above the project`;
    if (t === D && !DELETE_ASK.test(said)) return `the whole project folder ${t}`;
    return '';
  };
  const known = new Set([...text.matchAll(/(?:^|[\s;&|(])\$?(\w+)\s*=(?!=)|\b(?:for|read|foreach)\s+\(?\$?(\w+)|\bset\s+(\w+)=/gi)].map((m) => m[1] || m[2] || m[3]));
  const ctx = { home, env, known };
  let cwd = P.resolve(win ? dir.replace(/\//g, '\\') : dir);
  const inner = [...text.matchAll(/\b(?:cmd(?:\.exe)?\s+\/{1,2}[ck]|(?:powershell(?:\.exe)?|pwsh|bash|sh)\b[^"'\n;&|]*?\s-l?c(?:ommand)?)\s+(["'])([\s\S]*?)\1/gi)].map((m) => m[2]);
  for (const part of [...segments(text), ...inner.flatMap(segments)]) {
    if (/^\s*(?:echo|printf|git|grep|rg|cat)\b/i.test(part)) continue;
    const w = words(part.replace(/^(?:cmd(?:\.exe)?\s+\/{1,2}[ck]|(?:powershell(?:\.exe)?|pwsh)\b[^"']*?\s-c(?:ommand)?)\s+(?!["'])/i, '').replace(/(^|\s)\/\/(?=[a-z]\b)/gi, '$1/')); let i = w.findIndex((x) => !/^(?:sudo|command|time|nohup|\w+=\S*)$/i.test(x.text)); if (i < 0) continue;
    const name = w[i].text.replace(/^.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase(), args = w.slice(i + 1);
    if (/^(?:cd|chdir|pushd|set-location|sl)$/.test(name)) {
      const to = args.find((a) => !/^(?:-\w+|\/d)$/i.test(a.text)); const e = to ? expand(to, ctx) : win ? null : home; const next = e === null ? null : name === 'cd' && !to ? H : abs(e, cwd);
      if (next && next !== 'root') cwd = next; else if (next === 'root') cwd = win ? `${drive}\\` : '/';
      continue;
    }
    if (/^(?:format|format\.com)$/.test(name) && args.some((a) => /^[a-z]:$/i.test(a.text))) return 'a whole disk (format)';
    if (/^(?:diskpart|clear-disk|mkfs(?:\..+)?)$/.test(name) || (name === 'dd' && args.some((a) => /^of=(?:\/dev\/|\\\\\.\\)/i.test(a.text)))) return `a whole disk (${name})`;
    const dos = /^(?:rmdir|rd|del|erase)$/.test(name), isFlag = (a) => a.text.startsWith('-') || (dos && /^\/[a-z?]$/i.test(a.text)); // v Bashi je „/c“ disk, ne přepínač
    const flags = args.filter(isFlag).map((a) => a.text.toLowerCase()), targets = args.filter((a) => !isFlag(a));
    const deep = name === 'rm' || name === 'rimraf' ? name === 'rimraf' || flags.some((f) => /^-[a-z]*r|^--recursive|^-recurse/.test(f))
      : dos ? flags.some((f) => f === '/s' || /^-r/.test(f))
        : /^(?:remove-item|ri)$/.test(name) ? flags.some((f) => /^-r/.test(f)) : name === 'find' && /\s-delete\b|-exec\s+rm\b/.test(part);
    if (deep) for (const a of name === 'find' ? targets.slice(0, 1) : targets) for (const one of a.literal ? [a] : a.text.split(',').map((x) => ({ text: x, literal: false }))) {
      const e = expand(one, ctx); if (e === null) continue;
      if (name === 'find' && /-(?:mindepth|name|path|type|mtime|iname)\b/.test(part)) continue; // výběr podle jména nebo stáří, ne celá složka
      const hit = danger(abs(e, cwd)); if (hit) return hit;
    }
  }
  for (const m of text.matchAll(/(?:rmSync|rmdirSync|fs\.rm|rmtree)\s*\(\s*(["'`])([^"'`]+)\1/g)) { const hit = danger(abs(expand({ text: m[2], literal: false }, ctx) ?? '', cwd)); if (hit) return hit; }
  return '';
}

export const wideDeleteNote = (what) => `czek-guard: not run. It would delete ${what} with everything in it. Delete only the exact file or subfolder that this task needs gone, by its full path inside the project (check it with ls first; an empty variable or a wrong cd changes the target). If the user really wants this, tell them to do it themselves in File Explorer.`;
