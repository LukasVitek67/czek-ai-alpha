// Rok v patičce webu. A/B presetu web-design 5. 12. (docs/research/2026-12-05-design-skills): modely psaly „© 2025“
// ve 3 z 5 běhů (B, C, a dřívější běhy), i když OpenCode jim v <env> dává „Today's date“ a plán říká `date +%Y`.
// Po zápisu HTML guard najde copyright s jiným než aktuálním rokem a připojí krátkou poznámku (jednou na soubor a relaci).
import fs from 'node:fs';

const HTML = /\.html?$/i;
// © 2025 / &copy; 2025 / (c) 2025 / Copyright 2025 – jen samostatný rok, ne rozsah „2019–2026“ (ten je v pořádku)
const COPY = /(?:©|&copy;|&#169;|\(c\)|copyright)\s*(?:\d{4}\s*[–—-]\s*)?(\d{4})(?!\s*[–—-]\s*\d)/gi;

/** Roky v copyrightu, které nejsou aktuální (bez rozsahů končících aktuálním rokem). */
export function staleYears(text, year = new Date().getFullYear()) {
  const out = new Set();
  for (const m of String(text || '').matchAll(COPY)) {
    const y = Number(m[1]);
    const ranged = /[–—-]\s*$/.test(m[0].slice(0, m[0].length - m[1].length));
    if (!ranged && y >= 1990 && y !== year) out.add(y);
  }
  return [...out];
}

/** Po edit/write HTML: text poznámky, nebo ''. seen = Set „session|soubor“, ať se neopakuje. */
export function footYearCheck({ tool, file, session, seen, year = new Date().getFullYear() }) {
  if (!file || !HTML.test(file) || !/^(edit|write|multiedit)$/.test(tool)) return '';
  const key = `${session}|${file}`;
  if (seen.has(key)) return '';
  let text = '';
  try { if (fs.statSync(file).size > 2_000_000) return ''; text = fs.readFileSync(file, 'utf8'); } catch { return ''; }
  const bad = staleYears(text, year);
  if (!bad.length) return '';
  seen.add(key);
  if (seen.size > 500) seen.delete(seen.values().next().value);
  return `The copyright line in ${file.split(/[\\/]/).pop()} says ${bad.join(', ')}, but the current year is ${year}. Fix the year (or write it with JavaScript: new Date().getFullYear()).`;
}
