// Staré výstupy nástrojů v dotazu zkrátit, místo aby kvůli nim OpenCode shrnul celou historii. OpenCode posílá modelu
// každý dřívější výstup (soubor, příkaz, stránka) celý, dokud se nezaplní okno; pak všechno nahradí shrnutím a agent
// čte soubory znovu. Chaty uživatele 8.–10. 12.: 138 zkrácení historie, 2 hodiny z 12,5 h času kroků. Vlastní prune
// OpenCode běží až po dokončení odpovědi, dlouhé odpovědi o stovkách kroků nepomůže.
// Tady: nejnovější výstupy do KEEP_CHARS zůstanou celé, starším dlouhým zbude začátek a poznámka. Mění se jen kopie
// zpráv pro tento dotaz (v historii relace zůstává všechno). Pokyny (task) se nezkracují.
// ZDARMA_TRIM=0 vypne, ZDARMA_TRIM_CHARS změní rozpočet, ZDARMA_TRIM_SKILL=0 vrátí nezkrácené výstupy skill.
import { requestIn } from './acceptance.mjs';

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

// OpenCode v1.19.5 passes state.output (not tool metadata) to the model.
// Preserve only a bounded recovery footer already present in the original skill
// output and corroborated by the tool's metadata. Do not fetch or invent a path.
function skillRecoveryFooter(p, out) {
  const name = p.state.input?.name;
  const meta = p.state.metadata;
  const locator = meta?.outputPath;
  if (typeof name !== 'string' || name.trim() !== name || !name || /["<>\r\n]/.test(name) ||
      meta?.name !== name || meta.truncated !== true ||
      !out.startsWith('<skill_content name="' + name + '">\n# Skill: ' + name + '\n') ||
      (p.state.attachments != null && (!Array.isArray(p.state.attachments) || p.state.attachments.length)) ||
      typeof locator !== 'string' || locator.length > 640 || /[\p{C}\p{Zl}\p{Zp}"<>]/u.test(locator)) return '';
  // Only ordinary local absolute spool paths, never UNC, device paths or relative paths.
  const windows = /^[A-Za-z]:[\\/]/.test(locator);
  if (!windows && (!locator.startsWith('/') || locator.includes('\\'))) return '';
  const path = windows ? locator.replace(/\\/g, '/') : locator;
  const segments = path.split('/');
  if (path.includes('//') || segments.some(segment => segment === '..' || segment === '.') ||
      (windows && (/[:*?|]/.test(path.slice(2)) ||
        segments.slice(1).some(segment => /[ .]$/.test(segment)))) ||
      !/\/tool-output\/tool_[0-9a-f]{12}[0-9A-Za-z]{14}$/.test(path)) return '';
  const marker = 'The tool call succeeded but the output was truncated. Full output saved to: ' + locator + '\n';
  const hints = [
    'Use Grep to search the full content or Read with offset/limit to view specific sections.',
    'Use the Task tool to have explore agent process this file with Grep and Read (with offset/limit). Do NOT read the full file yourself - delegate to save context.',
  ];
  for (const hint of hints) {
    const footer = marker + hint;
    if (out.endsWith(footer) && /\n\n\.\.\.\d+ (?:bytes|lines) truncated\.\.\.\n\n$/.test(out.slice(-1200, -footer.length))) return footer;
  }
  return '';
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
        if (latest && activeCount < ACTIVE_SKILL_COUNT && activeChars + out.length <= allowance && completeSkill(p, name, out)) {
          activeChars += out.length;
          activeCount++;
        } else {
          const upstreamSkill = p.tool === 'skill' && p.state.metadata?.truncated === true;
          const recovery = upstreamSkill ? skillRecoveryFooter(p, out) : '';
          const excerpt = p.tool === 'bash' ? terminalExcerpt(out) : out.slice(0, HEAD).replace(/[\uD800-\uDBFF]$/, '');
          const advice = upstreamSkill ? 'The original skill output was already truncated.' : 'Run the tool again if you need the rest.';
          const note = `${excerpt}\n… [older ${p.tool} output trimmed to save context: ${out.length} characters. ${advice}]${recovery ? '\n' + recovery : ''}`;
          nextState = { ...nextState, output: note, attachments: [] };
          saved += out.length - note.length; changed = true;
        }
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

/**
 * Staré úvahy modelu: OpenCode je posílá zpět celé v každém dalším kroku (log 23. 12.: 24 000 znaků, desetina kontextu),
 * na další práci ale vliv nemají. Posledních KEEP_REASONING zůstane, starším zbude začátek. Prázdné nesmí být (DeepSeek
 * s nástroji pole vyžaduje) a podepsané úvahy (Claude) se nemění. ZDARMA_TRIM_REASONING=0 vypne.
 */
const KEEP_REASONING = 8, REASON_HEAD = 160;
export function trimReasoning(messages) {
  let trimmed = 0, saved = 0, seen = 0;
  if (!Array.isArray(messages) || process.env.ZDARMA_TRIM === '0' || process.env.ZDARMA_TRIM_REASONING === '0') return { trimmed, saved };
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i]?.parts;
    if (!Array.isArray(parts)) continue;
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k];
      if (p?.type !== 'reasoning' || typeof p.text !== 'string' || !p.text) continue;
      if (++seen <= KEEP_REASONING || p.text.length <= REASON_HEAD * 2 || /signature|redacted|encrypted/i.test(JSON.stringify(p.metadata || ''))) continue;
      const text = p.text.slice(0, REASON_HEAD).replace(/[\uD800-\uDBFF]$/, '') + ' …';
      saved += p.text.length - text.length; trimmed++; parts[k] = { ...p, text };
    }
  }
  return { trimmed, saved };
}
