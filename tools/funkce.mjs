// Registr všech funkcí czek-ai: co appka umí, čím se to ověřuje a jak to dopadlo naposled.
// node tools/funkce.mjs                         kontrola úplnosti + docs/FUNKCE.md (konec 1, když něco nikam nepatří)
// node tools/funkce.mjs testy <soubor>          načte výsledky „kód čas test/x.js“ po řádcích
// node tools/funkce.mjs zive <klíč> <ok|chyba|omezeně|nelze> "poznámka"   výsledek ruční nebo živé zkoušky
// node tools/funkce.mjs co [oblast]             testy, které k oblasti patří (pro spuštění)
import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OBLASTI, POMOCNE } from './funkce/seznam.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), at = (...p) => path.join(ROOT, ...p);
const DATA = at('tools/funkce/vysledky.json'), words = (s) => String(s || '').split(/\s+/).filter(Boolean);
const db = fs.existsSync(DATA) ? JSON.parse(fs.readFileSync(DATA, 'utf8')) : { testy: {}, zive: {} };
const save = () => { fs.writeFileSync(DATA + '.tmp', JSON.stringify({ testy: Object.fromEntries(Object.entries(db.testy).sort()), zive: Object.fromEntries(Object.entries(db.zive).sort()) }, null, 1) + '\n'); fs.renameSync(DATA + '.tmp', DATA); };
const now = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
const version = JSON.parse(fs.readFileSync(at('package.json'), 'utf8')).version;

const items = OBLASTI.flatMap(([a, area, list]) => list.map(([name, src, tests, ipc, live], i) => ({ id: a + (i + 1), a, area, name, src: words(src), tests: words(tests), ipc: words(ipc), live: live || '' })));
const liveKey = (it) => (/^[^\s]+:[^\s]+$/.test(it.live) ? it.live : it.live ? it.id : '');

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'testy') {
  let n = 0; for (const l of fs.readFileSync(args[0], 'utf8').split(/\r?\n/)) { const m = /^(\d+) (\d+)s test\/(\S+?)\.[cm]?js$/.exec(l.trim()); if (m) { db.testy[m[3]] = { ok: m[1] === '0', s: +m[2], kdy: now(), verze: version }; n++; } }
  save(); console.log('načteno', n);
} else if (cmd === 'zive') {
  const [key, state, note = ''] = args; if (!items.some((i) => liveKey(i) === key || i.id === key)) { console.error('neznámý klíč ' + key); process.exit(2); }
  db.zive[key] = { stav: state, pozn: note, kdy: now(), verze: version }; save();
} else if (cmd === 'co') { console.log([...new Set(items.filter((i) => !args[0] || i.a === args[0]).flatMap((i) => i.tests))].join('\n')); process.exit(0); }

// ---- úplnost: nic v kódu nesmí zůstat bez funkce
const files = (dir, re) => fs.readdirSync(at(dir)).filter((f) => re.test(f));
const inSrc = new Set(items.flatMap((i) => i.src)), inTests = new Set(items.flatMap((i) => i.tests)), ipc = items.flatMap((i) => i.ipc);
const known = [...files('src', /\.c?js$/), ...files('src/guard', /\.(mjs|js|cjs)$/).map((f) => 'guard/' + f), ...files('src/agents', /\.js$/).map((f) => 'agents/' + f), ...files('src/workbench', /\.js$/).map((f) => 'workbench/' + f), ...files('src/localAi', /\.js$/).map((f) => 'localAi/' + f), ...files('src/help', /\.js$/).map((f) => 'help/' + f), ...files('src/webai', /\.js$/).map((f) => 'webai/' + f), ...files('src/webai/providers', /\.js$/).map((f) => 'webai/providers/' + f)];
const calls = new Set(['src', 'src/workbench'].flatMap((dir) => files(dir, /\.js$/).flatMap((f) => [...fs.readFileSync(at(dir, f), 'utf8').matchAll(/ipcMain\.(?:handle|on)\('([^']+)'/g)].map((m) => m[1]))));
const holes = {
  'zdroj bez funkce': known.filter((f) => !inSrc.has(f)),
  'zdroj v seznamu, který už není': [...inSrc].filter((f) => !known.includes(f)),
  'volání okna bez funkce': [...calls].filter((c) => !ipc.some((p) => (p.endsWith('*') ? c.startsWith(p.slice(0, -1)) : p === c))),
  'test bez funkce': files('test', /\.[cm]?js$/).map((f) => f.replace(/\.[cm]?js$/, '')).filter((t) => !inTests.has(t)),
  'test v seznamu, který už není': [...inTests].filter((t) => !['.js', '.mjs', '.cjs'].some((e) => fs.existsSync(at('test', t + e)))),
};
let bad = 0; for (const [k, l] of Object.entries(holes)) if (l.length) { bad += l.length; console.log(`${k} (${l.length}): ${l.join(' ')}`); }

// ---- stav položky: neprošlý test nebo živá zkouška rozhoduje, bez výsledku je neověřená
const state = (all) => {
  const it = { ...all, tests: all.tests.filter((x) => !POMOCNE.test(x)) }; // měřidla a pomocné skripty se nepočítají
  const t = it.tests.map((x) => db.testy[x]), k = liveKey(it), z = (k && db.zive[k]) || db.zive[it.id], fail = it.tests.filter((x) => db.testy[x] && !db.testy[x].ok), miss = it.tests.filter((x) => !db.testy[x]);
  const s = z?.stav === 'chyba' || fail.length ? 'chyba' : z?.stav === 'nelze' ? 'nelze' : z?.stav === 'omezeně' ? 'omezeně' : miss.length === it.tests.length && !z ? 'neověřeno' : miss.length || (k && !z) ? 'zčásti' : 'ok';
  return { s, z, fail, miss, n: it.tests.length, kdy: [z?.kdy, ...t.map((x) => x?.kdy)].filter(Boolean).sort().pop() || '' };
};
const sum = {}, out = ['# Funkce czek-ai a jejich ověření', '', `Vytváří \`node tools/funkce.mjs\` ze seznamu \`tools/funkce/seznam.mjs\` a výsledků \`tools/funkce/vysledky.json\`. Verze ${version}, ${now()}.`, '', '@@', ''];
for (const [a, area] of OBLASTI) {
  out.push(`## ${a}. ${area}`, '', '| č. | funkce | stav | ověření | naposled |', '|---|---|---|---|---|');
  for (const it of items.filter((i) => i.a === a)) { const r = state(it); sum[r.s] = (sum[r.s] || 0) + 1; const how = [r.n ? `${r.n - r.miss.length - r.fail.length}/${r.n} testů` : '', r.fail.length ? 'neprošlo: ' + r.fail.join(', ') : '', r.miss.length && r.miss.length < 6 ? 'nespuštěno: ' + r.miss.join(', ') : '', r.z ? (r.z.pozn || r.z.stav) : liveKey(it) ? 'naživo zatím ne' : ''].filter(Boolean).join('; ').replace(/\|/g, '/'); out.push(`| ${it.id} | ${it.name} | ${r.s} | ${how} | ${r.kdy} |`); }
  out.push('');
}
out[out.indexOf('@@')] = `**${items.length} funkcí:** ` + ['ok', 'omezeně', 'zčásti', 'chyba', 'nelze', 'neověřeno'].filter((k) => sum[k]).map((k) => `${k} ${sum[k]}`).join(', ') + '. „Omezeně“ = funguje, ale služba dává jen část (limit, jiná cena), „zčásti“ = chybí část zkoušek, „nelze“ = bez účtu nebo klíče se nedá ověřit.';
fs.writeFileSync(at('docs/FUNKCE.md'), out.join('\n'));
console.log(`${items.length} funkcí · ` + Object.entries(sum).map(([k, v]) => `${k} ${v}`).join(' · ') + (bad ? ` · NEZAŘAZENO ${bad}` : ' · vše zařazené'));
if (bad && !cmd) process.exit(1); // zápis výsledku kvůli díře v seznamu neselže
