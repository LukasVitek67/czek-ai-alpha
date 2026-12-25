// Kontrola popisu agenta (docs/agent/*.md): každá kotva `soubor:řádek` «kus kódu» musí sedět s kódem.
//   node tools/agent-doc.mjs            kontrola (kód ≠ 0, když něco nesedí)
//   node tools/agent-doc.mjs --oprav    posunutá čísla řádků přepíše podle toho, kde kus kódu je teď
// Kotvy do cizího kódu: oc: = anomalyco/opencode ve značce v1.19.5, or: = kořen balíčku omniroute 3.8.53.
// Jejich složky dej do OC_SRC a OR_SRC, jinak se přeskočí.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), dir = path.join(root, 'docs/agent'), oprav = process.argv.includes('--oprav');
const jen = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const cache = new Map(), radky = (f) => { if (!cache.has(f)) { let r = null; try { r = fs.readFileSync(f, 'utf8').split(/\r?\n/); } catch {} cache.set(f, r); } return cache.get(f); };
const kde = (p) => (p.startsWith('oc:') ? process.env.OC_SRC && path.join(process.env.OC_SRC, p.slice(3)) : p.startsWith('or:') ? process.env.OR_SRC && path.join(process.env.OR_SRC, p.slice(3)) : path.join(root, p));
const norm = (s) => s.replace(/\s+/g, ' ').trim();
let vse = 0, dobre = 0, presne = 0, preskoceno = 0; const chyby = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md') && (!jen.length || jen.some((j) => x.includes(j)))).sort()) {
  const file = path.join(dir, f); let text = fs.readFileSync(file, 'utf8'); const zmeny = [];
  let n = 0, bad = 0;
  for (const m of text.matchAll(/`((?:oc:|or:)?[\w@./-]+\.\w+):(\d+)(?:[-–](\d+))?`\s*«([^»]+)»/g)) {
    n++; vse++;
    const [, p, od, do_, kus] = m, cesta = kde(p);
    if (!cesta) { preskoceno++; continue; }
    const r = radky(cesta); if (!r) { bad++; chyby.push(`${f}: ${p} neexistuje`); continue; }
    // tabulka v Markdownu píše svislou čáru jako \|
    const k = norm(kus.replace(/\\\|/g, '|')), i = Number(od) - 1, konec = do_ ? Number(do_) : i + 1;
    if (r.slice(i, konec).some((x) => norm(x).includes(k))) { dobre++; presne++; continue; }
    const mista = r.flatMap((x, j) => (norm(x).includes(k) ? [j] : [])).sort((a, b) => Math.abs(a - i) - Math.abs(b - i));
    if (mista.length && Math.abs(mista[0] - i) <= 2 && !oprav) { dobre++; continue; }
    if (mista.length && oprav) { zmeny.push([m.index, m[0], m[0].replace(`:${od}${do_ ? m[0].match(/:\d+([-–])/)[1] + do_ : ''}\``, `:${mista[0] + 1}\``)]); dobre++; continue; }
    bad++; chyby.push(`${f}: ${p}:${od} «${kus.slice(0, 80)}» ${mista.length ? `je na řádku ${mista[0] + 1}` : 'v souboru není'}`);
  }
  if (zmeny.length) { for (const [at, stare, nove] of zmeny.reverse()) text = text.slice(0, at) + nove + text.slice(at + stare.length); fs.writeFileSync(file, text); }
  console.log(`${f.padEnd(34)} ${String(Math.round(text.length / 1024)).padStart(4)} kB · kotev ${String(n).padStart(4)} · špatně ${bad}${zmeny.length ? ` · opraveno ${zmeny.length}` : ''}`);
}
for (const c of chyby.slice(0, Number(process.env.MAX || 60))) console.log('  ' + c);
console.log(`celkem kotev ${vse}, sedí ${dobre} (přesně na řádku ${presne}), špatně ${chyby.length}, přeskočeno ${preskoceno}`);
process.exitCode = chyby.length ? 1 : 0;
