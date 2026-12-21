// Staré výstupy nástrojů v dotazu zkrátit, místo aby kvůli nim OpenCode shrnul celou historii. OpenCode posílá modelu
// každý dřívější výstup (soubor, příkaz, stránka) celý, dokud se nezaplní okno; pak všechno nahradí shrnutím a agent
// čte soubory znovu. Chaty uživatele 8.–10. 12.: 138 zkrácení historie, 2 hodiny z 12,5 h času kroků. Vlastní prune
// OpenCode běží až po dokončení odpovědi, dlouhé odpovědi o stovkách kroků nepomůže.
// Tady: nejnovější výstupy do KEEP_CHARS zůstanou celé, starším dlouhým zbude začátek a poznámka. Mění se jen kopie
// zpráv pro tento dotaz (v historii relace zůstává všechno). Pokyny (task) se nezkracují.
// ZDARMA_TRIM=0 vypne, ZDARMA_TRIM_CHARS změní rozpočet, ZDARMA_TRIM_SKILL=0 vrátí nezkrácené výstupy skill.
const KEEP_CHARS = 24000; // ~8 000 tokenů posledních výstupů (dřív 60k → prompt rostl nad 60k a zabíjel free limity)
const KEEP_LAST = 4; // poslední výstupy vždy celé
const SHORT = 1000; // kratší výstupy nestojí za zkracování
const HEAD = 300;
const TRIMMABLE = new Set(['read', 'bash', 'grep', 'glob', 'list', 'webfetch', 'websearch', 'browser', 'browser_js', 'design', 'look', 'clone_site', 'brainstorm', 'css_inspect', 'css_find', 'css_conditions']);
const INPUT_KEYS = ['content', 'html', 'newString', 'oldString', 'patchText', 'commands'];

function trimInput(p, budgetActive) {
  if (!budgetActive || !p?.state?.input || typeof p.state.input !== 'object') return 0;
  let cut = 0; let next = null;
  for (const k of INPUT_KEYS) {
    const v = p.state.input[k];
    if (typeof v !== 'string' || v.length <= SHORT) continue;
    next = next || { ...p.state.input };
    const note = `${v.slice(0, HEAD)}\n… [older ${p.tool} input.${k} trimmed: ${v.length} characters.]`;
    next[k] = note;
    cut += v.length - note.length;
  }
  if (!next) return 0;
  return { input: next, saved: cut };
}

function terminalExcerpt(out) {
  const gap = '\n…\n';
  const headSize = 120;
  // Don't split UTF-16 surrogate pairs at either end of the omitted middle.
  const head = out.slice(0, headSize).replace(/[\uD800-\uDBFF]$/, '');
  const tail = out.slice(-(HEAD - headSize - gap.length)).replace(/^[\uDC00-\uDFFF]/, '');
  return head + gap + tail;
}

/** Upraví messages ([{ info, parts }]) na místě; vrátí { trimmed, saved }. Objekty částí nemění, nahrazuje kopiemi. */
export function trimToolOutputs(messages, budget = Number(process.env.ZDARMA_TRIM_CHARS) || KEEP_CHARS) {
  const none = { trimmed: 0, saved: 0 };
  if (!Array.isArray(messages) || process.env.ZDARMA_TRIM === '0') return none;
  let used = 0; let seen = 0; let trimmed = 0; let saved = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i]?.parts;
    if (!Array.isArray(parts)) continue;
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k];
      if (p?.type !== 'tool' || p.state?.status !== 'completed' || typeof p.state.output !== 'string') continue;
      if (p.state.time?.compacted) continue; // OpenCode ho už sám vyřadil
      seen++;
      const out = p.state.output;
      used += out.length;
      const inLen = p.state.input && typeof p.state.input === 'object'
        ? INPUT_KEYS.reduce((s, key) => s + (typeof p.state.input[key] === 'string' ? p.state.input[key].length : 0), 0) : 0;
      used += inLen;
      // skill patří mezi zkracovatelné od IT 9: nabytou historii skill (až 93 kB) doteď netrimoval, OpenCode
      // proto shrnul celou historii. ZDARMA_TRIM_SKILL=0 vrací staré chování (skill celé).
      const canTrim = TRIMMABLE.has(p.tool) || (p.tool === 'skill' && process.env.ZDARMA_TRIM_SKILL !== '0');
      if (seen <= KEEP_LAST || used <= budget) continue;
      let nextState = p.state;
      let changed = false;
      if (out.length > SHORT && canTrim) {
        const note = `${p.tool === 'bash' ? terminalExcerpt(out) : out.slice(0, HEAD)}\n… [older ${p.tool} output trimmed to save context: ${out.length} characters. Run the tool again if you need the rest.]`;
        nextState = { ...nextState, output: note, attachments: [] };
        saved += out.length - note.length; changed = true;
      }
      const inTrim = trimInput(p, true);
      if (inTrim && inTrim.saved > 0) {
        nextState = { ...nextState, input: inTrim.input };
        saved += inTrim.saved; changed = true;
      }
      if (changed) { parts[k] = { ...p, state: nextState }; trimmed++; }
    }
  }
  return { trimmed, saved };
}
