// Staré výstupy nástrojů v dotazu zkrátit, místo aby kvůli nim OpenCode shrnul celou historii. OpenCode posílá modelu
// každý dřívější výstup (soubor, příkaz, stránka) celý, dokud se nezaplní okno; pak všechno nahradí shrnutím a agent
// čte soubory znovu. Chaty uživatele 8.–10. 12.: 138 zkrácení historie, 2 hodiny z 12,5 h času kroků. Vlastní prune
// OpenCode běží až po dokončení odpovědi, dlouhé odpovědi o stovkách kroků nepomůže.
// Tady: nejnovější výstupy do KEEP_CHARS zůstanou celé, starším dlouhým zbude začátek a poznámka. Mění se jen kopie
// zpráv pro tento dotaz (v historii relace zůstává všechno). Pokyny (task) se nezkracují.
// ZDARMA_TRIM=0 vypne, ZDARMA_TRIM_CHARS změní rozpočet, ZDARMA_TRIM_SKILL=0 vrátí nezkrácené výstupy skill.
import { requestIn } from './acceptance.mjs';

const KEEP_CHARS = 60000; // ~23 000 tokenů posledních výstupů
const KEEP_LAST = 4; // poslední výstupy vždy celé
const SHORT = 1500; // kratší výstupy nestojí za zkracování
const HEAD = 300;
const TRIMMABLE = new Set(['read', 'bash', 'grep', 'glob', 'list', 'webfetch', 'websearch', 'browser', 'browser_js', 'design', 'look', 'clone_site', 'brainstorm', 'css_inspect', 'css_find', 'css_conditions']);


// Small current-task guides are useful beyond the four most recent tool calls.
// This is an additive allowance above the existing retention policy (not a
// global context limit); at most two complete text-only named loads.
const ACTIVE_SKILL_MAX = 8192;
const ACTIVE_SKILL_COUNT = 2;

function completeSkill(p, name, out) {
  const metadata = p.state.metadata;
  if (metadata?.name !== name || metadata.truncated ||
      (p.state.attachments != null && (!Array.isArray(p.state.attachments) || p.state.attachments.length))) return false;
  const header = '<skill_content name="' + name + '">';
  return (out.startsWith(header + '\n') || out.startsWith(header + '\r\n')) &&
    out.trimEnd().endsWith('\n</skill_content>') &&
    !out.includes('… [older skill output trimmed to save context:');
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
export function trimToolOutputs(messages, budget = Number(process.env.ZDARMA_TRIM_CHARS) || KEEP_CHARS, { isInternal = () => false } = {}) {
  const none = { trimmed: 0, saved: 0 };
  if (!Array.isArray(messages) || process.env.ZDARMA_TRIM === '0') return none;
  const allowance = Math.min(ACTIVE_SKILL_MAX, Math.max(0, Math.floor(budget / 4)));
  const active = allowance && process.env.ZDARMA_TRIM_SKILL !== '0'
    ? requestIn(messages, messages.length, isInternal, { attachmentBoundary: true }) : null;
  const names = new Set();
  let activeChars = 0; let activeCount = 0;
  let used = 0; let seen = 0; let trimmed = 0; let saved = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i]?.parts;
    if (!Array.isArray(parts)) continue;
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k];
      if (p?.type !== 'tool' || p.state?.status !== 'completed') continue;
      const name = p.state.input?.name;
      const named = active && i > active.start && p.tool === 'skill' &&
        typeof name === 'string' && name.trim() === name && !!name && !/["<>\r\n]/.test(name);
      const latest = named && !names.has(name);
      if (named) names.add(name); // even if it is compacted, truncated or too large
      if (typeof p.state.output !== 'string') continue;
      if (p.state.time?.compacted) continue; // OpenCode ho už sám vyřadil
      seen++;
      const out = p.state.output;
      used += out.length;
      // skill patří mezi zkracovatelné od IT 9: nabytou historii skill (až 93 kB) doteď netrimoval, OpenCode
      // proto shrnul celou historii. ZDARMA_TRIM_SKILL=0 vrací staré chování (skill celé).
      const canTrim = TRIMMABLE.has(p.tool) || (p.tool === 'skill' && process.env.ZDARMA_TRIM_SKILL !== '0');
      if (seen <= KEEP_LAST || used <= budget || out.length <= SHORT || !canTrim) continue;
      if (latest && activeCount < ACTIVE_SKILL_COUNT && activeChars + out.length <= allowance && completeSkill(p, name, out)) {
        activeChars += out.length;
        activeCount++;
        continue;
      }
      const note = `${p.tool === 'bash' ? terminalExcerpt(out) : out.slice(0, HEAD)}\n… [older ${p.tool} output trimmed to save context: ${out.length} characters. Run the tool again if you need the rest.]`;
      parts[k] = { ...p, state: { ...p.state, output: note, attachments: [] } };
      trimmed++; saved += out.length - note.length;
    }
  }
  return { trimmed, saved };
}
