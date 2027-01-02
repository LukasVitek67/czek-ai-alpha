// Program z doby před zadáním, připravený ke spuštění v `.czek/pred/`: „zrychli to, ale výstup musí být úplně stejný“ jde dokázat jen tím, že se stará
// a nová verze pustí nad stejnými daty. 2. 1. 2027, test/bench-real/kurty.mjs PROJEKT=sklad: model zrychlil inventuru, u dvou pohybů ve stejnou chvíli
// vypsal jiný a testy to nepoznaly. Git na to nestačí, starší práce z téhož chatu v něm ještě nebývá. Po kontrole se složka smaže (drop).
// Leží v projektu, aby program našel `node_modules`; testy v ní nejsou, aby je spouštěč testů nenašel podruhé.
import fs from 'node:fs'; import path from 'node:path';
import { TEST_FILE, NO_DIR } from './review.mjs';
import { encode, legacy } from './encoding.mjs';
const SECRET = /^\.env(?!\.(?:example|sample|template)$)|\.(?:pem|key|pfx|p12)$|^(?:keys|auth|credentials.*|service-account.*)\.json$/i, FILES = 3000, BYTES = 30e6, place = (dir) => path.join(dir, '.czek', 'pred');
/** Smaže kopii. */
export function drop(dir) { try { if (dir && fs.existsSync(place(dir))) fs.rmSync(place(dir), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* drží ji běžící program, uklidí se příště */ } }
/** before = Map(cesta → obsah před zadáním, null = soubor nebyl). → '.czek/pred', nebo '' (velký projekt, nic se nezměnilo). */
export function oldCopy(dir, before) {
  if (!dir || !before?.size || [...before.values()].some((v) => v === '')) return ''; // '' = soubor byl moc velký na zapamatování
  drop(dir); const out = place(dir), list = []; let bytes = 0, ok = true;
  (function walk(d, rel, k) { let l; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of l) { if (!ok) return; const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) { if (k < 10 && !NO_DIR.test(e.name)) walk(path.join(d, e.name), r, k + 1); continue; } if (!e.isFile() || SECRET.test(e.name) || TEST_FILE.test(r)) continue; let s; try { s = fs.statSync(path.join(d, e.name)).size; } catch { continue; } list.push(r); if (list.length > FILES || (bytes += s) > BYTES) ok = false; } })(dir, '', 0);
  if (!ok) return '';
  try { for (const r of list) { const p = path.join(out, r), b = before.get(path.join(dir, r)); if (b === null) continue; fs.mkdirSync(path.dirname(p), { recursive: true }); if (b === undefined) fs.copyFileSync(path.join(dir, r), p); else { const l = legacy(path.join(dir, r)); fs.writeFileSync(p, (l && encode(b, l.name).buf) || b); } }
    for (const [f, b] of before) { const r = path.relative(dir, f); if (b == null || r.startsWith('..') || path.isAbsolute(r) || TEST_FILE.test(r.replace(/\\/g, '/')) || SECRET.test(path.basename(f)) || fs.existsSync(path.join(out, r))) continue; fs.mkdirSync(path.dirname(path.join(out, r)), { recursive: true }); fs.writeFileSync(path.join(out, r), b); } // mezitím smazané
    return '.czek/pred'; } catch { drop(dir); return ''; }
}
