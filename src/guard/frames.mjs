// Selhaný příkaz ukáže jen „queue.test.js:29:10“, ne co na tom řádku je. Slabší model pak čte celý soubor znovu, nebo hádá: Gemini 3.5 Flash-Lite
// kvůli jednomu řádku testu osmkrát přepsala stejný soubor a šestkrát si přečetla celý test (31. 12. 2026). Ke výpisu se proto přidají řádky, na
// které chyba ukazuje (nejvýš tři místa v projektu), a když tatáž chyba přežije další úpravy, řekne se to. CZEK_FRAMES=0 vypne.
import fs from 'node:fs';
import path from 'node:path';

const EXT = String.raw`\.(?:[cm]?[jt]sx?|py|rb|go|php|vue|svelte)`;
const AT = new RegExp(String.raw`(?:file:\/\/\/?)?((?:[A-Za-z]:[\\/])?[^\s()"'<>|:*?]+(?: [^\s()"'<>|:*?]+)*?${EXT}):(\d+)(?::\d+)?`, 'g'), PY = /File "([^"]+\.py)", line (\d+)/g, TSC = /^([^\s()]+\.[cm]?tsx?)\((\d+),\d+\): error/gm;
const BEFORE = 6, AFTER = 1, MAX = 3, SKIP = /[\\/](?:node_modules|site-packages|dist|build|\.git)[\\/]|^node:/;
const why = (out) => (/^\s*(?:.*?(\S+ !== \S+).*|(?:AssertionError|[A-Z]\w*(?:Error|Exception))\b.*|(?:E\s+)?assert .*)$/m.exec(out)?.[0] || '').trim().slice(0, 160);

/** Místa v projektu, na která výpis ukazuje: [{ file, line, code }], bez těch, jejichž kód už ve výpisu je. */
export function frames(output, dir) {
  const out = String(output || '').replace(/\x1b\[[0-9;]*m/g, ''), hits = []; if (!dir) return hits;
  for (const m of [...out.matchAll(AT), ...out.matchAll(PY), ...out.matchAll(TSC)].sort((a, b) => a.index - b.index)) {
    let f = m[1]; try { f = decodeURIComponent(f); } catch {} const abs = path.resolve(dir, f), rel = path.relative(dir, abs), line = Number(m[2]);
    if (!line || rel.startsWith('..') || path.isAbsolute(rel) || SKIP.test(abs) || hits.some((h) => h.abs === abs && Math.abs(h.line - line) <= BEFORE)) continue;
    let l; try { if (fs.statSync(abs).size > 2e6) continue; l = fs.readFileSync(abs, 'utf8').split(/\r?\n/); } catch { continue; }
    const text = l[line - 1]; if (text === undefined || (text.trim().length > 8 && out.includes(text.trim()))) continue; // rustc, vitest a pytest řádek ukazují samy
    const from = Math.max(1, line - BEFORE), to = Math.min(l.length, line + AFTER);
    hits.push({ abs, file: rel.replace(/\\/g, '/'), line, code: l.slice(from - 1, to).map((t, i) => `${from + i === line ? '>' : ' '} ${from + i}: ${t.slice(0, 200)}`).join('\n') }); if (hits.length >= MAX) break;
  }
  return hits;
}

export class Frames {
  constructor() { this.seen = new Map(); }
  /** Dodatek k výpisu selhaného příkazu; '' = nic. edits = kolik úprav model v chatu zatím udělal. */
  note(sid, output, dir, edits = 0) {
    if (process.env.CZEK_FRAMES === '0') return ''; const hits = frames(output, dir); if (!hits.length) return '';
    const s = this.seen.get(sid) || new Map(); this.seen.set(sid, s); if (this.seen.size > 200) this.seen.delete(this.seen.keys().next().value);
    const h = hits[0], key = `${h.file}:${h.line}|${why(output)}`, was = s.get(key) || { runs: 0, edits: -1 }; if (edits > was.edits) was.runs++; was.edits = edits; s.set(key, was);
    const stuck = was.runs >= 3 ? `\nThis same failure (${h.file}:${h.line}) has now survived ${was.runs - 1} changes, so the idea behind them is wrong, not the details. Do not rewrite the file again. Read the marked line and the calls above it literally: what does each argument mean there (an id, an index, a count?), and what value does the test expect after each call? Say what your code does differently, then change only that.` : '';
    return `The code this output points to:\n${hits.map((x) => `${x.file}\n${x.code}`).join('\n')}${stuck}`;
  }
}
