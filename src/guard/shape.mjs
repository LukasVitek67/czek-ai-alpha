// Výstup nástrojů tak, aby z něj model měl to podstatné a nemusel se ptát znovu. Nápad a část čísel z huggingface/oppi
// (Apache-2.0, rozbor běhů z Harness Leaderboardu), ověřeno na chatech uživatele 8.–23. 12. 2026:
// - 75 výpisů příkazů nad 12 000 znaků (nejvíc grep v minifikovaných souborech) = 1,1 mil. znaků navíc, a každý se
//   posílá znovu v několika dalších krocích. Zůstane třetina začátku a dvě třetiny konce (chyba bývá na konci v 66 %
//   případů, na začátku ve 33 %), dlouhé řádky se zkrátí a celý výpis leží v souboru.
// - 13 % z 529 úprav: model hned znovu četl celý soubor, protože dostal jen „Edit applied successfully“. Teď dostane
//   čísla řádků a co na nich je.
// CZEK_SHAPE=0 vypne.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LIMIT = 12000, VIEW_LIMIT = 24000, LINE = 1500;
const off = () => process.env.CZEK_SHAPE === '0';

/** Jako v terminálu: z ukazatelů průběhu (\r) zůstane jen poslední stav řádku. */
export function collapseProgress(text) {
  if (!text.includes('\r')) return text;
  return text.replace(/\r\n/g, '\n').split('\n').map((l) => { const p = l.split('\r'); for (let i = p.length - 1; i >= 0; i--) if (p[i] !== '') return p[i]; return ''; }).join('\n');
}
const save = (text, dir) => {
  try {
    fs.mkdirSync(dir, { recursive: true });
    // staré výpisy pryč (jen vlastní soubory out-*.log starší než den)
    for (const f of fs.readdirSync(dir)) if (/^out-\d+-\w+\.log$/.test(f)) { const q = path.join(dir, f); try { if (Date.now() - fs.statSync(q).mtimeMs > 864e5) fs.unlinkSync(q); } catch {} }
    const file = path.join(dir, `out-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.log`);
    fs.writeFileSync(file, text);
    return file.split(path.sep).join('/');
  } catch { return null; }
};
/** Vrací upravený text, nebo null, když není co měnit. */
export function shapeShell(output, command = '', { dir = path.join(os.tmpdir(), 'czek-out'), limit } = {}) {
  if (off() || typeof output !== 'string') return null;
  const full = collapseProgress(output);
  // prosté zobrazení souboru chtěl model opravdu vidět → vyšší strop
  const max = limit || (/^\s*(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*)?(?:cat|sed\s+-n|head|tail)\s[^|;&]*$/.test(command) ? VIEW_LIMIT : LIMIT);
  let long = 0;
  const lines = full.split('\n').map((l) => { if (l.length <= LINE || full.length <= max) return l; long++; return `${l.slice(0, LINE - 300)} … [${l.length - LINE + 100} characters of this line omitted] … ${l.slice(-200)}`; });
  let text = lines.join('\n');
  if (!long && text.length <= max) return full === output ? null : full;
  const file = save(full, dir);
  const where = file ? ` Full output: ${file} (search it with the grep tool or read a range).` : '';
  if (text.length > max) {
    const head = Math.floor(max / 3), tail = max - head;
    let a = text.lastIndexOf('\n', head) + 1; if (a < head / 2) a = head;
    let b = text.indexOf('\n', text.length - tail) + 1; if (!b || b - (text.length - tail) > tail / 2) b = text.length - tail;
    const n = text.slice(a, b).split('\n').length;
    text = `${text.slice(0, a)}${text[a - 1] === '\n' ? '' : '\n'}[… ${b - a} characters, about ${n} lines omitted here.${where}]\n${text.slice(b)}`;
  } else text += `\n[${long} very long line${long > 1 ? 's' : ''} shortened (minified file?).${where} For matches inside such lines use: grep -o '.\\{0,80\\}PATTERN.\\{0,80\\}'.]`;
  return text;
}

/** Co je po úpravě v souboru: čísla řádků a jejich obsah (z unified diffu, který dělá samo OpenCode). */
export function editResult(diff, file, max = 1100) {
  if (off() || typeof diff !== 'string' || !diff.includes('@@')) return '';
  const spans = []; let line = 0, cur = null, add = 0, del = 0;
  for (const l of diff.split(/\r?\n/)) {
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l);
    if (h) { line = Number(h[1]); cur = null; continue; }
    if (!line || l.startsWith('\\')) continue;
    if (l[0] === '+') { add++; if (!cur) spans.push(cur = { from: line, lines: [] }); cur.lines.push(l.slice(1)); line++; }
    else if (l[0] === '-') { del++; if (!cur) spans.push(cur = { from: line, lines: [] }); }
    else { cur = null; line++; }
  }
  if (!spans.length) return '';
  const out = []; let left = max, cut = 0;
  for (const s of spans) {
    if (!s.lines.length) { out.push(`${s.from}: (lines removed here)`); continue; }
    const show = s.lines.length > 12 ? [...s.lines.slice(0, 5).map((t, i) => [s.from + i, t]), null, ...s.lines.slice(-3).map((t, i) => [s.from + s.lines.length - 3 + i, t])] : s.lines.map((t, i) => [s.from + i, t]);
    for (const x of show) {
      const t = x ? `${x[0]}: ${x[1].length > 160 ? x[1].slice(0, 160) + '…' : x[1]}` : '…';
      if (left - t.length < 0) { cut++; continue; }
      left -= t.length + 1; out.push(t);
    }
  }
  return `\n${path.basename(String(file || 'The file'))}: +${add} −${del}. These lines now read (the rest is unchanged, no need to read the file again):\n${out.join('\n')}${cut ? '\n…' : ''}`;
}
