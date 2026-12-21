// Jaký je to úkol (web, hra, oprava…)? Uživatel 19. 12.: appku má jít plně používat bez návodu → postup nevybírá
// on, ale appka podle první zprávy. Pravidla jsou v task-kinds.json (sdílí je i úvodní obrazovka a řazení modelů).
import fs from 'node:fs';

const RULES = (() => {
  try { return JSON.parse(fs.readFileSync(new URL('./task-kinds.json', import.meta.url), 'utf8')).kinds.map((k) => ({ ...k, re: new RegExp(k.re) })); } catch { return []; }
})();
export const plain = (s) => String(s || '').slice(0, 4000).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Otázka („co je…“, „jak funguje…“) není zadání práce. */
const QUESTION = /^\s*(co|jak|proc|kdo|kdy|kde|kolik|ktery|ktera|ktere|what|how|why|who|when|where|which|is|are|does|can you explain)\b/;

/** { id, preset, skill } nebo null. Vyhrává druh zmíněný nejdřív („web pro herní studio“ = web, „hra do prohlížeče“ = hra). */
export function taskKind(text) {
  const t = plain(text);
  if (!t.trim() || QUESTION.test(t)) return null;
  let best = null, at = Infinity;
  for (const k of RULES) {
    const i = t.search(k.re);
    if (i < 0 || (k.early && i > k.early)) continue;
    const pos = k.early ? -1 : i; // „oprav…“ na začátku platí, i když se dál mluví o webu
    if (pos < at) { at = pos; best = k; }
  }
  return best && { id: best.id, preset: best.preset, skill: best.skill };
}
