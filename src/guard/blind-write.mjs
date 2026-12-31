// write přes existující soubor, který model v tomto chatu neotevřel ani nenapsal → jednou zastavit a ukázat, co v něm je.
// Skutečné chaty za 40 dní: 8 ze 77 přepsání bylo naslepo, 3× index.html (jednou 45 tis. znaků), a uživatel se pak ptal,
// proč to šlo do souboru, který už měl. Vrácení změn v OpenCode nepomůže tam, kde jsou snímky vypnuté (velké složky).
// Pravidlo „nejdřív číst, pak zapisovat“ mají DeepSeek Harness a deer-flow (MIT) napevno; tady stojí nejvýš jeden krok:
// druhý zápis do téhož souboru projde a původní obsah se uloží do .czek/zaloha.
import fs from 'node:fs';
import path from 'node:path';

const MIN = 300; // kratší soubor je zanedbatelný (prázdná šablona)
const SKIP = /(?:^|[\\/])(?:node_modules|\.git|\.czek|dist|build|out|coverage)(?:[\\/])/i;
const norm = (s) => String(s || '').replace(/\\+/g, '/').toLowerCase();

// Příkazy, ve kterých jméno souboru zazní, ale obsah z nich model nezná. Živě 31. 12. 2026: Gemini 3.1 Flash-Lite udělala `touch docs/ISSUE-42.md`
// a pak zadání uživatele přepsala vymyšleným textem, protože zmínka v příkazu platila za přečtení.
const NO_LOOK = /^(?:touch|mkdir|ls|dir|stat|test|\[|find|rm|chmod|wc|file|which|du|tree|echo|printf|git\s+(?:add|rm|status|log|commit|push|checkout|restore|ls-files))\b/;
const looked = (command, name) => String(command).split(/&&|\|\||[;\n]/).some((s) => { const c = norm(s).trim().replace(/^(?:\(|\w+=\S+\s+)+/, ''), first = c.split(/(?<!\|)\|(?!\|)/)[0]; return first.includes(name) && (/>\s*\S*$/.test(first.slice(0, first.lastIndexOf(name))) || !NO_LOOK.test(first)); });
/** Zná model obsah souboru z tohoto chatu (četl ho nebo psal), nebo je ve shrnutí zkrácené historie? */
export function known(messages, file) {
  const name = norm(file).split('/').pop();
  for (const m of messages || []) for (const p of m?.parts || []) {
    if (p?.type === 'tool' && p.state?.status !== 'error' && !/^(?:glob|list)$/.test(p.tool) && (p.tool === 'bash' ? looked(p.state?.input?.command, name) : norm(JSON.stringify(p.state?.input || {})).includes(name))) return true;
    if (p?.type === 'text' && m.info?.role === 'assistant' && m.info.summary && norm(p.text).includes(name)) return true;
  }
  return false;
}

export class BlindWrites {
  constructor() { this.hist = new Map(); this.asked = new Set(); }
  see(sid, messages) { this.hist.delete(sid); this.hist.set(sid, messages); if (this.hist.size > 40) this.hist.delete(this.hist.keys().next().value); }
  /** { block } = zastavit s vysvětlením, { backup } = pustit, původní obsah je uložený, null = nic. */
  check(sid, args, root) {
    try {
      const messages = this.hist.get(sid), f = args?.filePath || args?.file_path;
      if (!messages || !f || typeof args.content !== 'string') return null;
      const file = path.resolve(root || '.', f), rel = path.relative(root || '.', file), shown = rel && !rel.startsWith('..') ? rel : file;
      if (SKIP.test(norm(shown) + '/')) return null;
      const st = fs.statSync(file, { throwIfNoEntry: false });
      if (!st?.isFile() || st.size < MIN) return null;
      const start = messages[0]?.info?.time?.created;
      if (start && st.birthtimeMs >= start) return null; // vznikl až v tomto chatu (šablona z npm create apod.)
      const key = `${sid}|${norm(file)}`;
      if (this.asked.has(key)) { this.asked.delete(key); return { backup: this.save(file, root) }; }
      if (known(messages, file)) return null;
      const text = fs.readFileSync(file, 'utf8');
      if (text === args.content) return null;
      this.asked.add(key); if (this.asked.size > 200) this.asked.delete(this.asked.values().next().value);
      const head = text.includes('\u0000') ? '(binary file)' : text.split('\n').slice(0, 12).join('\n').slice(0, 600), ext = path.extname(shown);
      return { block: `Not written: ${shown} already exists (${text.length} characters, changed ${st.mtime.toISOString().slice(0, 10)}) and you have not opened it in this chat. Writing would destroy work that may matter to the user. It begins:\n${head}\n\nIf this is something else than what you are making, keep it and write to a new name (e.g. ${shown.slice(0, shown.length - ext.length)}-2${ext} or a new folder) and tell the user where it is. If the user asked to replace or change this file, read it first, or call write again with the same path.` };
    } catch { return null; }
  }
  save(file, root) {
    try {
      const dir = path.join(root || path.dirname(file), '.czek', 'zaloha'); fs.mkdirSync(dir, { recursive: true });
      const to = path.join(dir, `${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}-${path.basename(file)}`); fs.copyFileSync(file, to);
      return path.relative(root || '.', to).replace(/\\/g, '/');
    } catch { return ''; }
  }
}
