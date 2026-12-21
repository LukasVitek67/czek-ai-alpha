'use strict';
// Poučení z vlastních chyb: co modely v daném oboru kazí (tools/skill-bench) → pár vět do systémového promptu.
// Jen pro silné modely (slabším v měření před/po škodila), viz lessons.json. CZEK_LESSONS=0 vypne.
const L = require('./lessons.json');
const skills = require('./modelSkills');
/** Text poučení pro model a obor, nebo ''. */
function lessonsFor(id, sk) {
  if (process.env.CZEK_LESSONS === '0' || !L.skills[sk] || !skills.strong(id)) return '';
  return 'Known pitfalls for this kind of task, check them before you finish:\n' + L.skills[sk].map((x) => '- ' + x).join('\n');
}
/** Přidá poučení na konec první systémové zprávy (stejné celou konverzaci, mezipaměť promptu se nerozbíjí). Zprávy nemění. */
function withLessons(messages, id, sk) {
  const t = lessonsFor(id, sk);
  if (!t || !Array.isArray(messages)) return messages;
  const i = messages.findIndex((m) => m?.role === 'system');
  if (i < 0) return [{ role: 'system', content: t }, ...messages];
  const m = messages[i], content = typeof m.content === 'string' ? m.content + '\n\n' + t : Array.isArray(m.content) ? [...m.content, { type: 'text', text: t }] : t;
  return messages.map((x, k) => (k === i ? { ...m, content } : x));
}
/** Model, který se na těžké úloze „upřemýšlí“ (dojdou mu tokeny a neodpoví nic), dostane nižší úroveň přemýšlení.
 *  Mění jen výchozí úroveň appky (medium nebo nic); co si zvolí uživatel (low, high…), zůstane. */
function effortFor(id, now) {
  return process.env.CZEK_LESSONS !== '0' && (now == null || now === 'medium') && L.effort?.[skills.family(id)] || now;
}
module.exports = { lessonsFor, withLessons, effortFor };
