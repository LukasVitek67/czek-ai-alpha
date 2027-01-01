// Výsledek se neuklízí. Nemotron Lightning 1. 1. 2027 (úloha „program“, test/bench-real/repo.mjs): program z zadání napsal, ověřil a smazal jako
// dočasný soubor, třikrát za sebou, a skončil bez něj (1 test ze 6). Soubor, který v tomhle chatu sám vytvořil a který zadání nebo dokument, na
// který odkazuje, jmenuje, proto nesmaže. Přepsat ho smí, smazat ho smí, když to uživatel chce. CZEK_KEEP_RESULT=0 vypne.
import fs from 'node:fs'; import path from 'node:path';
import { specFiles } from './review.mjs';
const WANTS = /\b(?:sma[zž]|vyma[zž]|odstra[nň]|zru[sš]|ukli[dď]|delete|remove|drop|clean ?up|erase)/iu, base = (f) => String(f).split(/[\\/]/).pop();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export class Results {
  constructor() { this.made = new Map(); }
  /** Soubor, který agent napsal nástrojem write. */
  wrote(sid, file) { if (!file) return; const s = this.made.get(sid) || this.made.set(sid, new Set()).get(sid); if (this.made.size > 200) this.made.delete(this.made.keys().next().value); s.add(path.resolve(file)); }
  /** Jméno výsledku, který by příkaz smazal, nebo ''. said = zadání uživatele. */
  lost(sid, command, { dir = process.cwd(), said = '' } = {}) {
    const made = this.made.get(sid), text = String(command || ''); if (process.env.CZEK_KEEP_RESULT === '0' || !made?.size || !/\b(?:rm|del|erase|unlink|Remove-Item|ri)\b/i.test(text) || WANTS.test(said)) return '';
    const parts = text.split(/&&|\|\||[;\n]/); let spec = null;
    for (const [i, p] of parts.entries()) {
      const m = /^\s*(?:sudo\s+)?(?:rm|del|erase|unlink|Remove-Item|ri)\b(.*)$/i.exec(p); if (!m) continue; const rest = parts.slice(i + 1).join('\n');
      for (const f of made) {
        const n = base(f); if (!new RegExp(`(?:^|[\\s"'/\\\\])${esc(n)}(?=$|[\\s"'])`, process.platform === 'win32' ? 'i' : '').test(m[1]) || !fs.existsSync(f)) continue;
        if (new RegExp(`>\\s*["']?[^\\s"']*${esc(n)}|\\b(?:cp|mv)\\b[^\\n]*${esc(n)}`).test(rest)) continue; // hned ho vytvoří znovu
        spec ??= [said, ...specFiles(said, dir).map((s) => { try { return fs.readFileSync(path.join(dir, s), 'utf8').slice(0, 60000); } catch { return ''; } })].join('\n');
        if (new RegExp(`(?<![\\w.-])${esc(n)}(?![\\w-])`, 'i').test(spec)) return n;
      }
    }
    return '';
  }
}
export const keepNote = (n) => `czek-ai: not deleted. ${n} is the result the user asked for, not a leftover, and it must stay in the project. If its content is wrong, edit it or write it again over the old one. If it already works, you are done: finish with the message for the user.`;
