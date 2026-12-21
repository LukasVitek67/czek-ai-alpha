'use strict';
// Totéž co src/guard/task-kind.mjs pro hlavní proces (guard je ESM a běží v OpenCode). Pravidla jsou jedna.
const { kinds } = require('./guard/task-kinds.json');
const RULES = kinds.map((k) => ({ ...k, re: new RegExp(k.re) }));
const plain = (s) => String(s || '').slice(0, 4000).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const QUESTION = /^\s*(co|jak|proc|kdo|kdy|kde|kolik|ktery|ktera|ktere|what|how|why|who|when|where|which|is|are|does|can you explain)\b/;
function taskKind(text) {
  const t = plain(text);
  if (!t.trim() || QUESTION.test(t)) return null;
  let best = null, at = Infinity;
  for (const k of RULES) {
    const i = t.search(k.re);
    if (i < 0 || (k.early && i > k.early)) continue;
    const pos = k.early ? -1 : i;
    if (pos < at) { at = pos; best = k; }
  }
  return best && { id: best.id, preset: best.preset, skill: best.skill };
}
module.exports = { taskKind, kinds };
