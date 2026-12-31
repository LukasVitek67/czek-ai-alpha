// Soubory projektu hned na začátku chatu. Ve 130 měřených bězích šel jeden celý krok z 8 až 20 jen na `glob **/*` nebo `ls`
// (31. 12. 2026) a třetina skutečných chatů začínala `ls -la`. Malý projekt dostane model celý, velká složka jen první úroveň.
// Seznam se udělá jednou za chat a pak se nemění, aby začátek dotazu zůstal stejný. CZEK_FILELIST=0 vypne.
import fs from 'node:fs';
import path from 'node:path';

const SKIP = /^(?:node_modules|\.git|\.hg|\.svn|dist|build|out|target|\.next|\.nuxt|\.venv|venv|__pycache__|\.czek|\.cache|\.idea|\.vs|coverage|vendor|\.DS_Store|Thumbs\.db)$/i;
const MAX_FILES = 80, MAX_DIRS = 40, MAX_TOP = 100, MAX_CHARS = 3500;
const SECRET = /^\.env(?:\..+)?$|\.(?:pem|key|pfx|p12)$/i; // jména tajných souborů modelu k ničemu nejsou

/** Text pro model, nebo '' (složka nejde číst, domovská složka, kořen disku). */
export function fileList(dir) {
  let top; try { const r = path.resolve(dir), home = process.env.USERPROFILE || process.env.HOME; if (path.dirname(r) === r || (home && path.resolve(home) === r)) return ''; top = fs.readdirSync(r, { withFileTypes: true }); } catch { return ''; }
  const seen = top.filter((e) => !SKIP.test(e.name) && !SECRET.test(e.name));
  if (!seen.length) return `# Project folder\n${top.length ? 'It holds nothing but generated or hidden files.' : 'It is empty.'} (when this chat started)`;
  const groups = []; let files = 0, dirs = 0, small = true;
  const walk = (d, rel) => {
    if (++dirs > MAX_DIRS) { small = false; return; }
    let list; try { list = fs.readdirSync(d, { withFileTypes: true }).filter((e) => !SKIP.test(e.name) && !SECRET.test(e.name)); } catch { return; }
    const f = list.filter((e) => !e.isDirectory()).map((e) => e.name); if ((files += f.length) > MAX_FILES) { small = false; return; }
    if (f.length) groups.push(`${rel ? rel + '/: ' : ''}${f.join(' · ')}`);
    for (const e of list) if (e.isDirectory() && small) walk(path.join(d, e.name), rel ? `${rel}/${e.name}` : e.name);
  };
  walk(path.resolve(dir), '');
  const whole = small && groups.join('\n').length <= MAX_CHARS;
  const names = seen.map((e) => e.name + (e.isDirectory() ? '/' : '')).sort((a, b) => b.endsWith('/') - a.endsWith('/') || a.localeCompare(b));
  const body = whole ? groups.join('\n') : names.slice(0, MAX_TOP).join(' · ') + (names.length > MAX_TOP ? ` · … ${names.length - MAX_TOP} more` : '');
  return `# Project folder when this chat started (${whole ? 'every file' : 'top level only'}; do not list it again just to look around)\n${body.slice(0, MAX_CHARS)}`;
}
