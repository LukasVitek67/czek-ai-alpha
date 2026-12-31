// „Testy neměň“: když uživatel zakáže měnit testy, nesmí je model přepsat, aby prošly. Gemini 3.1 Flash-Lite 31. 12. 2026 po čtyřech
// stejných pádech třikrát upravila očekávanou hodnotu v testu a ohlásila „Testy nyní procházejí“, ač zadání znělo „Testy neměň“.
// Platí pro existující soubory testů, dokud uživatel v dalších zprávách změnu testů sám nechce. CZEK_KEEP_TESTS=0 vypne.
import fs from 'node:fs';
import path from 'node:path';

const T = String.raw`(?:(?:the |any |existing |those |these )*tests?(?: files?)?|testy|test[ůu]|testech|testovac[ií] soubory|soubory (?:s )?test[ůuy])`, W = String.raw`[^.,;!?\n]{0,25}?`;
const NO = new RegExp(String.raw`(?:^|[^\p{L}])(?:${T}\s${W}(?:neměň|nemeň|nemen|neupravuj|nesahej|nepřepisuj|neprepisuj|nech(?:ej|te)? (?:být|byt|jak)|se nesm[ií] (?:m[eě]nit|upravovat))|(?:neměň|nemeň|nemen|neupravuj|nepřepisuj|neprepisuj|nesahej na|bez (?:změny|zmeny|úpravy|upravy))(?:te)?\s${W}${T}|(?:do not|don'?t|never|without)\s+(?:change|changing|modify|modifying|edit|editing|touch|touching|alter|altering)\s${W}${T})(?![\p{L}])`, 'iu');
const YES = new RegExp(String.raw`(?:^|[^\p{L}])(?:(?:uprav|oprav|změň|zmen|přepiš|prepis|aktualizuj|můžeš (?:měnit|upravit))(?:te)?\s${W}${T}|(?:you (?:can|may) )?(?:update|change|fix|edit|rewrite)\s${W}${T})(?![\p{L}])`, 'iu');
const TEST = /(?:^|\/)(?:tests?|__tests__|spec|e2e)\/|(?:^|\/)(?:test_[^/]+\.py|[^/]+[._-](?:test|spec)\.[^/]+|[^/]+_test\.\w+|[^/]+Tests?\.(?:java|kt|cs))$/i;

/** true = zpráva měnit testy zakazuje, false = výslovně dovoluje, null = nic neříká. */
export const testsRule = (text) => { const t = String(text || ''); return NO.test(t) ? true : YES.test(t) ? false : null; };
/** Soubor testu uvnitř projektu, který už existuje? */
export function testFile(file, dir) {
  if (!file || !dir) return ''; const abs = path.resolve(dir, String(file)), rel = path.relative(dir, abs).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !TEST.test(rel)) return ''; try { return fs.statSync(abs).isFile() ? rel : ''; } catch { return ''; }
}
/** Soubory, do kterých příkaz zapisuje: sed -i, přesměrování, tee, mv, cp, rm, git checkout nechává být (vrací původní). */
function writesTo(command) {
  const out = []; for (const part of String(command || '').split(/&&|\|\||[;\n|]/)) {
    const w = (part.match(/"[^"]*"|'[^']*'|[^\s"'<>]+|>>?/g) || []).map((x) => x.replace(/^["']|["']$/g, '')); w.forEach((x, i) => { if (/^>>?$/.test(x) && w[i + 1]) out.push(w[i + 1]); });
    const files = w.slice(1).filter((x) => !x.startsWith('-') && !/^>/.test(x));
    if (/^(?:sed|perl)$/.test(w[0]) && w.some((x) => /^-\w*i/.test(x))) out.push(...files); else if (/^(?:tee|rm|truncate)$/.test(w[0])) out.push(...files); else if (w[0] === 'mv') out.push(...files); else if (w[0] === 'cp') out.push(...files.slice(-1));
  }
  return out;
}

export class KeepTests {
  constructor() { this.on = new Map(); }
  said(sid, text) { const r = testsRule(text); if (r === null) return; this.on.delete(sid); if (r) { this.on.set(sid, true); if (this.on.size > 300) this.on.delete(this.on.keys().next().value); } }
  /** Pomocný agent má vlastní relaci a zadání od modelu, ne od uživatele → platí zákaz z hlavního chatu. parentOf(sid) → id nebo ''. */
  async checkAll(sid, tool, args, dir, parentOf) {
    if (!this.on.size || this.on.has(sid)) return this.check(sid, tool, args, dir);
    if (!this.check([...this.on.keys()][0], tool, args, dir)) return null; // test se nemění → není na co se ptát
    const parent = await parentOf(sid).catch(() => ''); return parent ? this.check(parent, tool, args, dir) : null;
  }
  /** Text odmítnutí, nebo null. */
  check(sid, tool, args, dir) {
    if (process.env.CZEK_KEEP_TESTS === '0' || !this.on.has(sid)) return null;
    const files = tool === 'bash' ? writesTo(args?.command).map((f) => path.resolve(args?.workdir ? path.resolve(dir || '.', args.workdir) : dir || '.', f)) : /^(?:edit|multiedit|write)$/.test(tool) ? [args?.filePath || args?.file_path] : tool === 'apply_patch' ? [...String(args?.patchText || '').matchAll(/^\*\*\* (?:Update|Delete) File: (.+)$/gm)].map((m) => m[1].trim()) : [];
    const hit = files.map((f) => testFile(f, dir)).find(Boolean);
    return hit ? `the user said the tests must not be changed, so ${hit} stays as it is. The test shows what the code has to do: change the code. If you are sure the test itself is wrong, leave it alone, finish the rest and tell the user which test and why.` : null;
  }
}
