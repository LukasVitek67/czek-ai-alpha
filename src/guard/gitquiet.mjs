// Pracovní soubory agenta (.czek: snímky obrazovky, zálohy, stažené weby) nepatří do změn ani do commitu projektu. Zapíše se
// jen místní seznam Gitu (.git/info/exclude), soubor .gitignore uživatele se nemění. CZEK_GIT_QUIET=0 vypne.
import fs from 'node:fs';
import path from 'node:path';

export function quietGit(dir) {
  if (process.env.CZEK_GIT_QUIET === '0' || !dir) return false;
  try {
    let at = path.resolve(dir); while (!fs.existsSync(path.join(at, '.git'))) { const up = path.dirname(at); if (up === at) return false; at = up; }
    let git = path.join(at, '.git');
    if (fs.statSync(git).isFile()) { // pracovní složka (git worktree) → společná složka repozitáře
      git = path.resolve(at, fs.readFileSync(git, 'utf8').replace(/^gitdir:\s*/, '').trim());
      const common = path.join(git, 'commondir'); if (fs.existsSync(common)) git = path.resolve(git, fs.readFileSync(common, 'utf8').trim());
    }
    if (!fs.existsSync(path.join(git, 'HEAD'))) return false;
    const file = path.join(git, 'info', 'exclude'), old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (old.split(/\r?\n/).some((l) => /^\/?\.czek\/?$/.test(l.trim()))) return false;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, (old && !old.endsWith('\n') ? '\n' : '') + '.czek/\n'); return true;
  } catch { return false; }
}
