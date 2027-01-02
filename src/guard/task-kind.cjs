'use strict';
// A single, bounded classifier for the router and OpenCode's installed plugin.
// Missing data should disable automatic selection, not prevent the entire guard from loading.
const kinds = [], rules = [];
try {
  const spec = require('./task-kinds.json');
  if (!Array.isArray(spec.kinds)) throw new TypeError('missing task list');
  for (const [index, kind] of spec.kinds.entries()) {
    // A malformed rule must neither match everything nor disable unrelated workflows.
    try {
      if (!kind?.id || !kind.skill || typeof kind.re !== 'string' || !kind.re.trim()) throw new TypeError('invalid task');
      const re = new RegExp(kind.re);
      if (re.test('')) throw new TypeError('empty match');
      rules.push({ ...kind, re });
      kinds.push(kind);
    } catch {
      console.warn('[czek-ai] Skipping invalid workflow rule at index ' + index);
    }
  }
} catch {
  console.warn('[czek-ai] Automatic workflows unavailable: cannot load task-kinds.json');
}

const plain = s => String(s || '').slice(0, 4000).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const question = /^\s*(?:(?:please|prosim)[,\s]+)?(?:co|jak|proc|kdo|kdy|kde|kolik|ktery|ktera|ktere|vysvetli(?:te)?|what|how|why|who|when|where|which|is|are|does|explain|can you explain)\b/;
const isQuestion = text => question.test(plain(text));

// The provider sees recovery prompts as user turns. Their error text, filenames and examples
// must not select a different domain. Keep these prefixes specific to the guard's own messages.
const internal = /^(?:czek-ai: keep going, round|czek-ai: you changed the window of a desktop app|czek-ai: before you finish, check your work once|czek-ai (?:compared the agreed names with your code|opened your page in a real browser|saved the page you posted in the chat|stopped a loop|loop, round)|You answered as if|You announced the next step|You ended with a question about starting|You left part of the task|Your previous (?:reply (?:was cut off|wrote a tool call)|tool call was rejected by validation)|The (?:previous attempt failed because the model provider|previous model \(a free OpenCode Zen model\)|model stopped responding in the middle|project still does not compile|conversation was compacted|previous request exceeded the provider's size limit))/;
const isInternalPrompt = text => internal.test(String(text || '').slice(0, 200).trimStart());

/** { id, preset, skill } nebo null. Vyhrává druh zmíněný nejdřív („web pro herní studio“ = web, „hra do prohlížeče“ = hra). */
function taskKind(text) {
  const t = plain(text);
  if (!t.trim() || question.test(t) || isInternalPrompt(text)) return null;
  let best = null, at = Infinity;
  for (const k of rules) {
    const i = t.search(k.re);
    if (i < 0 || (k.early && i > k.early)) continue;
    const pos = k.early ? -1 : i; // „oprav…“ na začátku platí, i když se dál mluví o webu
    if (pos < at) { at = pos; best = k; }
  }
  return best && { id: best.id, preset: best.preset, skill: best.skill };
}

module.exports = { internal, kinds, plain, taskKind, isQuestion, isInternalPrompt };
