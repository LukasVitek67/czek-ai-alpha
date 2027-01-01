// Seznam úkolů, který uživatel vidí u běžící práce. OpenCode má na to nástroj todowrite, jenže slabší modely volají v kroku jediný
// nástroj, takže každá změna seznamu stála celý krok, a často ho založily a už neaktualizovaly („0 of 6 completed“, proto byl od 13. 11.
// 2026 vypnutý). Tady jede seznam zdarma: `plan` a `step` jsou parametry běžných nástrojů. Změřeno 31. 12. 2026 na volných modelech:
// když plán existuje, číslo kroku vyplnily v 15 z 16 volání; plán samy od sebe založily jen v 1 z 15, po připomínce ve výsledku prvního
// nástroje obě Gemini Flash-Lite v 8 z 8 (Nemotron 30B nikdy, tam seznam není). Stav jde do okna v metadatech volání (czekPlan).
// CZEK_PLAN=0 vypne.
const S = (description) => ({ type: 'string', description });
// Vestavěné nástroje dávají pluginu jen schéma Effect, ne JSON (registry.ts) → přesné schéma OpenCode 1.19.5; test/oc-plan.js hlídá, že sedí.
const BUILTIN = {
  bash: { properties: { command: S('The command to execute'), timeout: { type: 'integer', description: 'Optional timeout in milliseconds' }, workdir: S("Directory to run the command in, instead of 'cd'. Defaults to the current directory.") }, required: ['command'] },
  edit: { properties: { filePath: S('The absolute path to the file to modify'), oldString: S('The text to replace'), newString: S('The text to replace it with (must be different from oldString)'), replaceAll: { type: 'boolean', description: 'Replace all occurrences of oldString (default false)' } }, required: ['filePath', 'oldString', 'newString'] },
  write: { properties: { content: S('The content to write to the file'), filePath: S('The absolute path to the file to write (must be absolute, not relative)') }, required: ['content', 'filePath'] },
  glob: { properties: { pattern: S('The glob pattern to match files against'), path: S('Directory to search in. Omit it for the current working directory; never send "undefined" or "null".') }, required: ['pattern'] },
  grep: { properties: { pattern: S('The regex pattern to search for in file contents'), path: S('The directory to search in. Defaults to the current working directory.'), include: S('File pattern to include in the search (e.g. "*.js", "*.{ts,tsx}")') }, required: ['pattern'] },
};
export const PLAN_TOOLS = /^(?:read|bash|edit|write|glob|grep|browser|design)$/;
const PLAN_FIRST = /^(?:read|bash|glob|write)$/; // čím úkoly začínají; jinde by popis jen přidával znaky do každého dotazu
// Strop: Qwen4 35B jednou (1. 1. 2027) psal do seznamu prázdné řetězce pořád dál a krok stál tisíce tokenů. Služby, které odpověď vedou podle schématu, ho tak zastaví.
const PLAN = { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 7, description: "Task list the user watches: 3-7 short steps in the user's language. Once, with an early call of a task with 3+ steps." };
const STEP = { type: 'integer', description: 'Plan step this call works on (1-based)' };
const clean = (v) => { let l = v; if (typeof l === 'string') { try { l = JSON.parse(l); } catch { l = l.split(/\r?\n|;\s+/); } } return (Array.isArray(l) ? l : []).map((x) => String(typeof x === 'object' && x ? x.step || x.text || x.content || '' : x).replace(/^\s*(?:[-*•]|\d+[.)]|\[[ x]\])\s*/i, '').replace(/\s+/g, ' ').trim().slice(0, 90)).filter(Boolean).slice(0, 9); };

/** Schéma nástroje s `plan` a `step` (hook tool.definition); undefined = neznámé schéma, nechat být. */
export function planSchema(toolID, schema) {
  const id = String(toolID), base = schema?.properties ? schema : BUILTIN[id] && { type: 'object', ...BUILTIN[id], additionalProperties: false };
  if (!PLAN_TOOLS.test(id) || !base || base.properties.step) return schema;
  return { ...base, properties: { ...base.properties, ...(PLAN_FIRST.test(id) ? { plan: PLAN } : {}), step: STEP } };
}
/**
 * OpenCode zapíše do historie tentýž objekt argumentů, který dostane plugin. Pro práci s nástrojem se z něj plan, step a files vyjmou
 * (hlídač smyček by jinak opakované volání nepoznal) a pak se vrátí, ať model svoje volání vidí tak, jak ho poslal.
 */
export async function hidden(args, run) {
  const kept = {}; if (args && typeof args === 'object') for (const k of ['plan', 'step', 'files', 'paths']) if (args[k] !== undefined) { kept[k] = args[k]; delete args[k]; }
  try { return await run(kept); } finally { if (args && typeof args === 'object') Object.assign(args, kept); }
}

export class Plans {
  constructor() { this.s = new Map(); }
  /** Nové zadání: starý seznam končí, `several` = zadání vypadá na víc kroků, takže si o seznam řekneme. */
  start(sid, several) { this.s.delete(sid); this.s.set(sid, { items: [], at: 0, several: !!several, asked: 0, calls: 0 }); if (this.s.size > 200) this.s.delete(this.s.keys().next().value); }
  /** Posune seznam podle plan a step z volání. Vrací true, když se změnil. */
  take(sid, args) {
    if (!args || typeof args !== 'object' || (args.plan === undefined && args.step === undefined)) return false;
    const plan = clean(args.plan), n = Math.trunc(Number(args.step));
    let x = this.s.get(sid); if (!x) { this.start(sid, false); x = this.s.get(sid); }
    const was = JSON.stringify(x.items);
    // Seznam už je: Gemini ho opisovala do každého volání (31. 12. 2026) nebo k číslu 12 přidala dvě položky. Nový platí, jen když má tři a víc
    // kroků a číslo do něj patří; opsaný se do historie nevrací, jinak ho model opisuje pořád dál.
    const other = plan.length > 1 && plan.join('\n') !== x.items.map((i) => i.text).join('\n'), take = other && (!x.items.length || (plan.length > 2 && (args.step === undefined || (n >= 1 && n <= plan.length))));
    if (!take && (x.items.length || plan.length < 2)) delete args.plan; // pokažený seznam (prázdné položky) do historie taky ne, model by ho četl v každém dalším kroku
    if (take) { const done = new Set(x.items.filter((i) => i.status === 'done').map((i) => i.text)); x.items = plan.map((text) => ({ text, status: done.has(text) ? 'done' : 'todo' })); x.at = 0; if (!(n >= 1)) this.#go(x, 1); }
    if (n >= 1 && n <= x.items.length) this.#go(x, n);
    return JSON.stringify(x.items) !== was;
  }
  #go(x, n) { if (n < x.at) { x.items.forEach((i, k) => { if (i.status === 'now') i.status = 'todo'; if (k === n - 1) i.status = 'now'; }); x.at = n; return; } // vrátil se opravit dřívější krok: hotové pozdější zůstanou
    x.items.forEach((i, k) => { if (k < n - 1) i.status = 'done'; else if (k === n - 1) i.status = 'now'; else if (i.status === 'now') i.status = 'todo'; }); x.at = n; }
  items(sid) { return this.s.get(sid)?.items || []; }
  /** Model vede seznam nástrojem todowrite (uživatel si ho zapnul): náš nechtít. Terminal-Bench 1. 1. 2027: v 5 ze 7 úloh připomínka tvrdila, že seznam není, hned po jeho založení. */
  own(sid) { const x = this.s.get(sid); if (x) x.several = false; }
  /** Připomínka do výsledku nástroje, nejvýš dvakrát za zadání. */
  ask(sid) {
    const x = this.s.get(sid); if (!x) return ''; x.calls++;
    if (x.items.length || !x.several || x.asked >= 2 || (x.asked && x.calls < 4)) return '';
    x.asked++; return 'czek-ai: the user sees no task list yet. Add `plan` (3-7 short steps in the user\'s language) and `step` to your next tool call; later calls carry only `step`. No separate call for it.';
  }
}
