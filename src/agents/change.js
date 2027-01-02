'use strict';
// Úprava souboru, jak ji ohlásil program (Claude Code, Codex, Antigravity) → tvar, který karta úpravy v OpenCode umí nakreslit (filediff).
const fs = require('fs'), path = require('path');
const MAX = 60000; // delší rozdíl by jen nafoukl uložený chat, změny ukáže panel Změny

const lines = (t) => (t === '' ? [] : String(t).replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n'));
function count(before, after) {
  let a = lines(before), b = lines(after), i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; a = a.slice(i); b = b.slice(i);
  while (a.length && b.length && a.at(-1) === b.at(-1)) { a.pop(); b.pop(); } return { additions: b.length, deletions: a.length };
}
/** { file, patch } nebo { file, before, after } → filediff; null = není co ukázat. */
function changeOf(c) {
  if (!c?.file) return null; const file = String(c.file).replace(/\\/g, '/');
  if (typeof c.patch === 'string' && /^@@ /m.test(c.patch)) {
    if (c.patch.length > MAX) return null; const body = c.patch.replace(/\r\n/g, '\n'), n = (re) => (body.match(re) || []).length;
    return { file, patch: /^--- /m.test(body) ? body : `--- ${file}\n+++ ${file}\n${body}`, additions: n(/^\+(?!\+\+ )/gm), deletions: n(/^-(?!-- )/gm) };
  }
  if (typeof c.before !== 'string' && typeof c.after !== 'string') return null;
  const before = c.before || '', after = c.after || ''; if (before === after || before.length + after.length > MAX) return null;
  return { file, before, after, ...count(before, after) };
}
/** Nástroj Claude Code Edit, MultiEdit a Write. Write přepisuje celý soubor, proto se dosavadní obsah vezme z disku (ještě se nezapsalo). */
function claudeChange(name, i, cwd) {
  const file = i?.file_path; if (!file) return null;
  if (Array.isArray(i.edits)) return changeOf({ file, before: i.edits.map((e) => e.old_string || '').join('\n'), after: i.edits.map((e) => e.new_string || '').join('\n') });
  if (typeof i.new_string === 'string') return changeOf({ file, before: i.old_string || '', after: i.new_string });
  if (typeof i.content !== 'string') return null;
  let before = ''; try { const f = path.resolve(cwd || '.', file), st = fs.statSync(f); if (st.size <= MAX) before = fs.readFileSync(f, 'utf8'); } catch {} // nový soubor
  return changeOf({ file, before: before === i.content ? '' : before, after: i.content });
}
/** Codex: u změny rozdíl, u nového a smazaného souboru celý obsah. Víc souborů naráz = bez rozdílu, karta umí jen jeden. */
function codexChange(changes) {
  if (changes?.length !== 1) return null; const c = changes[0], type = c.kind?.type || c.kind, diff = String(c.diff || '');
  return changeOf(/^@@ /m.test(diff) ? { file: c.path, patch: diff } : type === 'delete' ? { file: c.path, before: diff, after: '' } : { file: c.path, before: '', after: diff });
}
/** Antigravity: přednost má blok diff v content; když chybí, zkusí rozbalit parametry edit_file / write_file. */
function antigravityChange(u) {
  const d = (u?.content || []).filter((c) => c?.type === 'diff');
  if (d.length > 1) return null;
  if (d.length === 1) return changeOf({ file: String(d[0].path || '').replace(/^\/(?=[A-Za-z]:)/, ''), before: d[0].oldText || '', after: d[0].newText || '' });
  const a = u?.rawInput || u?.args || {}, file = a.Path || a.TargetFile || a.AbsolutePath || a.file_path || u?.locations?.[0]?.path;
  if (!file) return null;
  if (Array.isArray(a.Edits) && a.Edits.length) return changeOf({ file, before: a.Edits.map((e) => e?.Target || '').join('\n'), after: a.Edits.map((e) => e?.Replacement || '').join('\n') });
  if (typeof a.Replacement === 'string') return changeOf({ file, before: a.Target || '', after: a.Replacement });
  if (typeof a.Content === 'string' && !a.Overwrite && !a.Append) return changeOf({ file, before: '', after: a.Content });
  return null;
}
module.exports = { changeOf, claudeChange, codexChange, antigravityChange };
