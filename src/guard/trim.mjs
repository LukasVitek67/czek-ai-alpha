// Staré výstupy nástrojů v dotazu zkrátit, místo aby kvůli nim OpenCode shrnul celou historii. OpenCode posílá modelu
// každý dřívější výstup (soubor, příkaz, stránka) celý, dokud se nezaplní okno; pak všechno nahradí shrnutím a agent
// čte soubory znovu. Chaty uživatele 8.–10. 12.: 138 zkrácení historie, 2 hodiny z 12,5 h času kroků. Vlastní prune
// OpenCode běží až po dokončení odpovědi, dlouhé odpovědi o stovkách kroků nepomůže.
// Tady: nejnovější výstupy zůstanou celé, starším dlouhým zbude začátek a poznámka. Mění se jen kopie zpráv pro tento
// dotaz (v historii relace zůstává všechno). Pokyny (task) se nezkracují.
//
// Zkracuje se PO DÁVKÁCH: nic, dokud výstupy a úvahy nepřerostou HIGH_CHARS, pak najednou nejstarší tak, aby zbylo
// LOW_CHARS. Dřív okno 24 000 znaků klouzalo s každým krokem, takže se v každém dotazu změnilo místo uprostřed historie
// a poskytovatel musel vše za ním zpracovat znovu – v dotazech z 12.–24. 12. 2026 to dělalo 45 % znovu čteného textu.
// Zásada „začátek dotazu se nemění, jen se přidává“ je z DeepSeek Harness (MIT), Kimi Code (MIT) a Codex (Apache-2.0).
// Hranice se počítá jen z historie (žádný stav), takže v dalším kroku i po restartu vyjde stejně. Výstupy, které model
// ještě neviděl (poslední krok), se nezkracují nikdy – dřív z pěti souborů přečtených najednou dostal jen čtyři.
// ZDARMA_TRIM=0 vypne, CZEK_TRIM_BATCH=0 = staré klouzavé okno, ZDARMA_TRIM_CHARS = klouzavé okno s tímto rozpočtem,
// ZDARMA_TRIM_SKILL=0 vrátí nezkrácené výstupy skill.
import { requestIn } from './acceptance.mjs';

const KEEP_CHARS = 24000; // ~8 000 tokenů posledních výstupů (dřív 60k → prompt rostl nad 60k a zabíjel free limity)
const HIGH_CHARS = 80000, LOW_CHARS = 24000; // dávka: až nad HIGH, pak na LOW (volba podle přehrání skutečných chatů: docs/research/2026-12-24-harnessy)
const KEEP_LAST = 4; // poslední výstupy vždy celé
const KEEP_REASONING = 8, REASON_HEAD = 600; // úvahy: kolik posledních zůstane u klouzavého okna, kolik znaků zbude ze starých (84 % úvah je kratších než dvojnásobek a zůstane celých)
const SHORT = 1000; // kratší výstupy nestojí za zkracování
const HEAD = 300;
const TRIMMABLE = new Set(['read', 'read_many', 'bash', 'grep', 'glob', 'list', 'webfetch', 'websearch', 'web_search', 'research', 'browser', 'browser_js', 'design', 'look', 'clone_site', 'brainstorm', 'css_inspect', 'css_find', 'css_conditions']);
const INPUT_KEYS = ['content', 'html', 'newString', 'oldString', 'patchText', 'commands'];
const signed = (p) => /signature|redacted|encrypted/i.test(JSON.stringify(p.metadata || ''));
const weight = (p) => {
  if (p?.type === 'reasoning') return typeof p.text === 'string' && p.text.length > REASON_HEAD * 2 && !signed(p) ? p.text.length : 0;
  if (p?.type !== 'tool' || p.state?.status !== 'completed' || typeof p.state.output !== 'string' || p.state.time?.compacted) return 0;
  const inp = p.state.input && typeof p.state.input === 'object' ? p.state.input : {};
  return p.state.output.length + INPUT_KEYS.reduce((n, k) => n + (typeof inp[k] === 'string' ? inp[k].length : 0), 0);
};

/** Pořadí první zprávy, která zůstane celá (0 = nic nezkracovat); všechno před ní je „staré“. */
export function trimCut(messages, high = HIGH_CHARS, low = LOW_CHARS) {
  if (!Array.isArray(messages)) return 0;
  const size = [], tools = []; let cut = 0, sum = 0, count = 0;
  for (let i = 0; i < messages.length; i++) {
    const parts = Array.isArray(messages[i]?.parts) ? messages[i].parts : [];
    size[i] = parts.reduce((n, p) => n + weight(p), 0);
    tools[i] = parts.filter((p) => p?.type === 'tool' && weight(p)).length;
    sum += size[i]; count += tools[i];
    if (!size[i] || sum <= high) continue;
    // krok i ještě model neviděl; poslední výstupy zůstávají, pokud samy nezabírají skoro celou mez
    while (cut < i && sum > low && (count - tools[cut] >= KEEP_LAST || sum > high * 0.75)) { sum -= size[cut]; count -= tools[cut]; cut++; }
  }
  return cut;
}
const batching = (budget) => budget === undefined && !Number(process.env.ZDARMA_TRIM_CHARS) && process.env.CZEK_TRIM_BATCH !== '0';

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
export function trimToolOutputs(messages, budget, { isInternal = () => false, cut = null } = {}) {
  const none = { trimmed: 0, saved: 0 };
  if (!Array.isArray(messages) || process.env.ZDARMA_TRIM === '0') return none;
  const edge = batching(budget) ? cut ?? trimCut(messages) : null; // zprávy před hranicí jsou staré
  if (edge === 0) return none;
  budget ??= Number(process.env.ZDARMA_TRIM_CHARS) || KEEP_CHARS;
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
      if (edge !== null ? i >= edge : seen <= KEEP_LAST || used <= budget) continue;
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
 * Staré dlouhé úvahy modelu: OpenCode je posílá zpět celé v každém dalším kroku (log 23. 12.: 24 000 znaků, desetina
 * kontextu). Úvahy modelu pomáhají (src/reasoning.js), proto se zkracují jen ty nejdelší ve staré části historie a zbude
 * z nich 600 znaků (do 24. 12. jen 160). Prázdné nesmí být (DeepSeek
 * s nástroji pole vyžaduje) a podepsané úvahy (Claude) se nemění. Zkracují se se stejnou dávkou jako výstupy nástrojů.
 * ZDARMA_TRIM_REASONING=0 vypne.
 */
export function trimReasoning(messages, { cut = null } = {}) {
  let trimmed = 0, saved = 0, seen = 0;
  if (!Array.isArray(messages) || process.env.ZDARMA_TRIM === '0' || process.env.ZDARMA_TRIM_REASONING === '0') return { trimmed, saved };
  const edge = batching() ? cut ?? trimCut(messages) : null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i]?.parts;
    if (!Array.isArray(parts)) continue;
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k];
      if (p?.type !== 'reasoning' || typeof p.text !== 'string' || !p.text) continue;
      seen++;
      if ((edge !== null ? i >= edge : seen <= KEEP_REASONING) || p.text.length <= REASON_HEAD * 2 || signed(p)) continue;
      const text = p.text.slice(0, REASON_HEAD).replace(/[\uD800-\uDBFF]$/, '') + ' …';
      saved += p.text.length - text.length; trimmed++; parts[k] = { ...p, text };
    }
  }
  return { trimmed, saved };
}
