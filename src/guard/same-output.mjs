// Nástroj vrátil znak po znaku totéž, co má model v dotazu ještě celé (soubor čtený podruhé beze změny, stejný výpis
// příkazu): místo opakování krátká zpráva, kde to je. Skutečné chaty za 21 dní: 100 z 1 334 delších výstupů, 1,26 mil.
// znaků. Nápad z Qwen Code (Apache-2.0, tools/read-file.ts „unchanged file“); navíc: jen když je dřívější výstup opravdu
// v dotazu (po zkrácení historie ne) a jen jednou – když si model o totéž řekne znovu, dostane to celé.
const MIN = 3000;
const TOOLS = /^(read|read_many|bash|webfetch|skill|grep)$/;
const label = (tool, i = {}) => { const s = String(i.filePath || i.command || i.url || i.name || i.pattern || (i.files || []).join(', ') || '').replace(/\s+/g, ' ').trim(); return `${tool}${s ? ' ' + (s.length > 120 ? s.slice(0, 117) + '…' : s) : ''}`; };

export class SameOutput {
  constructor(min = MIN) { this.min = min; this.s = new Map(); }
  /** Po zkrácení historie: které výstupy jsou v dotazu celé. */
  see(sid, messages) {
    const old = this.s.get(sid), whole = new Map();
    for (const m of messages || []) for (const p of m?.parts || []) {
      const o = p?.type === 'tool' && p.state?.status === 'completed' && TOOLS.test(p.tool) && !p.state.time?.compacted ? p.state.output : null;
      if (typeof o === 'string' && o.length >= this.min) whole.set(o, label(p.tool, p.state.input));
    }
    this.s.set(sid, { whole, told: old?.told || new Set() });
    if (this.s.size > 100) this.s.delete(this.s.keys().next().value);
  }
  /** Náhradní text, nebo null = nechat výstup celý. */
  check(sid, tool, output) {
    const s = this.s.get(sid);
    if (!s || typeof output !== 'string' || output.length < this.min || !TOOLS.test(tool)) return null;
    let from = s.whole.get(output);
    // hlídač mohl k dřívějšímu výstupu přidat poznámku na konec
    if (!from) for (const [o, l] of s.whole) if (o.length > output.length && o.length < output.length + 4000 && o.startsWith(output) && /^\s*(?:<system-reminder>|\[Czek AI \/ acceptance review\])/.test(o.slice(output.length))) { from = l; break; }
    if (!from) return null;
    const key = tool + output.length + output.slice(0, 200) + output.slice(-200);
    if (s.told.has(key)) { s.told.delete(key); return null; }
    s.told.add(key);
    return `Unchanged: the result is identical, character for character, to your earlier call "${from}", which is still in this conversation in full. Use that one; nothing has changed since. (Repeat the call if you really need the text again.)`;
  }
}
