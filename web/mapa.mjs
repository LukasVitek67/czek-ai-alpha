// Podstránka s mapou všeho, co czek-ai umí: /mapa/ a /en/map/. Obsah web/mapa-data.mjs, služby ze src/providers.js, dovednosti ze skills/catalog.json.
// Bez skriptu zůstanou čitelné seznamy, rozložení a čáry dělá web/mapa.js.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { execFileSync } from 'node:child_process';
import rows from './mapa-data.mjs'; import { OBLASTI, POMOCNE } from '../tools/funkce/seznam.mjs';
const require = createRequire(import.meta.url), root = path.join(import.meta.dirname, '..'), words = (s) => String(s || '').split(/\s+/).filter(Boolean);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const version = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'release.json'), 'utf8')).version, older = (a, b) => a.localeCompare(b, 'en', { numeric: true }) < 0;
function load() {
  const fun = new Map(OBLASTI.flatMap(([a, , list]) => list.map(([, src, tests], i) => [a + (i + 1), { src: words(src).map((f) => 'src/' + f), tests: words(tests) }])));
  const testFile = new Map(fs.readdirSync(path.join(root, 'test')).map((f) => [f.replace(/\.[cm]?js$/, ''), f]));
  const hubs = [], nodes = []; let hub;
  for (const r of rows.trim().split(/\r?\n/).filter(Boolean)) {
    const p = r.split(/\s*\|\s*/), kind = p[0][0], id = p[0].replace(/^[#+-]\s*/, ''), to = (i) => words((p[i] || '').replace(/,/g, ' '));
    if (kind === '#') { hub = { id, t: [p[1], p[2]], d: [p[3], p[4]], to: to(5) }; hubs.push(hub); continue; }
    const [code, since] = p[1].split('@'); if (kind !== '+' && kind !== '-' && since && older(version, since)) continue; p[1] = kind === '+' ? p[1] : code;
    const n = { id, hub: hub.id, k: kind === '+' ? 'obsahuje' : kind === '-' ? 'nahrazuje' : 'umi', t: [p[2], p[3]], d: [p[4], p[5]], to: to(6) };
    if (n.k === 'obsahuje') n.url = p[1]; if (n.k === 'umi') { const f = fun.get(p[1]); if (!f) throw new Error(`mapa: ${id} má neznámý kód ${p[1]}`); n.src = f.src; n.tests = f.tests.filter((x) => testFile.has(x)).map((x) => testFile.get(x)); }
    nodes.push(n);
  }
  const local = new Set(['ollama', 'lmstudio', 'freellmapi', 'omniroute']);
  for (const p of require('../src/providers.js').PROVIDERS) if (!local.has(p.id)) nodes.push({ id: 's-' + p.id, hub: 'sluzby', k: 'sluzba', t: [p.name, p.nameEn || p.name].map((x) => x.replace(/ \((?:GLM|lokálně|MoonMath|Meituan|Harvard|AI Singapore|komunitní|community|vlastní účet|own account|DashScope Intl)\)/, '')), d: [p.note || 'Funguje bez klíče.', p.noteEn || 'Works without a key.'], url: p.keyUrl, to: [] });
  const cat = JSON.parse(fs.readFileSync(path.join(root, 'skills/catalog.json'), 'utf8')), en = JSON.parse(fs.readFileSync(path.join(root, 'skills/catalog.en.json'), 'utf8')), G = { work: ['Dovednosti: práce s kódem', 'Skills: working with code'], visual: ['Dovednosti: vzhled', 'Skills: looks'], motion: ['Dovednosti: pohyb', 'Skills: motion'], '3d': ['Dovednosti: 3D', 'Skills: 3D'], niche: ['Dovednosti: speciální', 'Skills: special'] };
  const old = hubs.findIndex((h) => h.id === 'dovednosti'), base = hubs.splice(old, 1)[0];
  for (const [g, t] of Object.entries(G)) hubs.push({ id: 'd-' + g, t, d: base.d, to: [], skills: true });
  for (const h of hubs) h.to = h.to.flatMap((x) => (x === 'dovednosti' ? ['d-work', 'd-visual'] : [x])); for (const [a, b] of [['d-visual', 'd-motion'], ['d-motion', 'd-3d'], ['d-work', 'd-niche']]) hubs.find((h) => h.id === a).to.push(b);
  const cap = (s) => s[0].toUpperCase() + s.slice(1).replace(/\.?$/, '.');
  for (const s of cat.skills) nodes.push({ id: 'd-' + s.name + '-s', hub: 'd-' + s.group, k: 'dovednost', t: [s.name, s.name], d: [cap(s.summary), cap(en.skills[s.name]?.summary || s.summary)], url: cat.sources[s.source]?.url || undefined, to: [] });
  const known = new Set(nodes.map((n) => n.id)), hk = new Set(hubs.map((h) => h.id)); for (const n of nodes) for (const x of n.to) if (!known.has(x)) throw new Error(`mapa: ${n.id} → ${x} neexistuje`); for (const h of hubs) for (const x of h.to) if (!hk.has(x)) throw new Error(`mapa: oblast ${h.id} → ${x} neexistuje`);
  // řádky a počet změn u každého souboru, na který se odkazuje
  const log = execFileSync('git', ['log', '--format=', '--name-only', '--', 'src'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }), ch = {}; for (const f of log.split('\n')) if (f) ch[f] = (ch[f] || 0) + 1;
  const files = {}; for (const f of new Set(nodes.flatMap((n) => n.src || []))) if (fs.existsSync(path.join(root, f))) files[f] = [fs.readFileSync(path.join(root, f), 'utf8').split('\n').length, ch[f] || 1];
  return { hubs, nodes, files };
}
const M = load(); export const mapCount = M.nodes.length;
const tests = new Set(OBLASTI.flatMap(([, , l]) => l.flatMap((x) => words(x[2]).filter((f) => !POMOCNE.test(f))))).size; // testy přiřazené k funkcím, bez pomocných programů

export function mapPage(lang, { t, num, word, REPO, PAGE }) {
  const L = lang === 'cs' ? 0 : 1, up = L ? '../../' : '../', home = L ? '../' : '../', nb = (s) => t(s, s);
  const KINDS = [['', t('Všechno', 'Everything')], ['umi', t('Umí', 'Does')], ['nahrazuje', t('Nahrazuje', 'Replaces')], ['obsahuje', t('Staví na', 'Builds on')], ['sluzba', t('AI služby', 'AI services')], ['dovednost', t('Dovednosti', 'Skills')]], n = (k) => M.nodes.filter((x) => !k || x.k === k).length;
  const title = t('Co všechno je v czek-ai', 'Everything in czek-ai'), desc = t(`Mapa ${n('')} funkcí, služeb a dovedností czek-ai a jak na sebe navazují.`, `A map of ${n('')} features, services and skills in czek-ai and how they connect.`);
  const data = { uzly: Object.fromEntries(M.nodes.map((x) => [x.id, { o: x.hub, k: x.k, t: nb(x.t[L]), d: nb(x.d[L]), v: x.to, ...(x.url ? { u: x.url } : {}), ...(x.src?.length ? { s: x.src.filter((f) => M.files[f]) } : {}), ...(x.tests?.length ? { z: x.tests } : {}) }])), oblasti: Object.fromEntries(M.hubs.map((h) => [h.id, { t: nb(h.t[L]), d: nb(h.d[L]), v: h.to }])), soubory: M.files, repo: REPO + '/blob/main/',
    text: { navazuje: t('Navazuje na', 'Builds on'), pouziva: t('Navazuje na něj', 'Used by'), kod: t('Kód', 'Code'), testy: t('Testy', 'Tests'), radku: L ? { one: 'line', other: 'lines' } : { one: 'řádek', few: 'řádky', other: 'řádků' }, zmen: L ? { one: 'change', other: 'changes' } : { one: 'změna', few: 'změny', other: 'změn' }, web: t('Otevřít stránku', 'Open the page'), dalsi: t('a další', 'and more:'), nic: t('Nic takového tu není.', 'Nothing like that here.'), patri: t('V oblasti', 'In'), ukazat: t('Ukázat celou oblast', 'Show the whole area'), druh: Object.fromEntries([['umi', t('czek-ai umí', 'czek-ai does')], ['nahrazuje', t('Stačí místo', 'Enough instead of')], ['obsahuje', t('czek-ai staví na', 'czek-ai builds on')], ['sluzba', t('AI služba', 'AI service')], ['dovednost', t('Dovednost', 'Skill')]]) } };
  const other = L ? '../../mapa/' : '../en/map/';
  return `<!doctype html>
<html lang="${lang}" class="mapa-html">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}"><meta name="theme-color" content="#f2b632">
<link rel="canonical" href="${PAGE}${L ? 'en/map/' : 'mapa/'}"><link rel="alternate" hreflang="cs" href="${PAGE}mapa/"><link rel="alternate" hreflang="en" href="${PAGE}en/map/">
<meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${PAGE}img/mapa.${lang}.png"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${up}icons/czek.svg" type="image/svg+xml"><link rel="preload" href="${up}fonts/special-gothic-lat.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${up}style.css"><link rel="stylesheet" href="${up}mapa.css">
</head>
<body class="mapa-body">
<header class="lista mapa-lista"><div><a class="jmeno" href="${home}" aria-label="${t('czek-ai, úvodní stránka', 'czek-ai, home page')}">${word}</a><h1>${title}</h1><p class="soucty">${t(`${num(Object.values(M.files).reduce((a, f) => a + f[0], 0))} řádků kódu, ${num(tests)} testů.`, `${num(Object.values(M.files).reduce((a, f) => a + f[0], 0))} lines of code, ${num(tests)} tests.`)}</p>
  <span class="lista-konec"><a href="${REPO}">GitHub</a><a href="${other}" lang="${L ? 'cs' : 'en'}" hreflang="${L ? 'cs' : 'en'}">${L ? 'Česky' : 'English'}</a></span></div></header>
<main class="mapa" id="mapa">
  <div class="ovladani"><div class="druhy" role="group" aria-label="${t('Co zvýraznit', 'What to highlight')}">${KINDS.map(([k, name], i) => `<button type="button" data-druh="${k}" aria-pressed="${!i}"><span>${name}</span> <b>${n(k)}</b></button>`).join('')}</div>
    <label class="najit"><input type="search" placeholder="${t('Najít v mapě', 'Find in the map')}" aria-label="${t('Najít v mapě', 'Find in the map')}" autocomplete="off" spellcheck="false"><output></output></label>
    <div class="lupa" role="group" aria-label="${t('Přiblížení', 'Zoom')}"><button type="button" data-lupa="+" aria-label="${t('Přiblížit', 'Zoom in')}">+</button><button type="button" data-lupa="-" aria-label="${t('Oddálit', 'Zoom out')}">−</button><button type="button" data-lupa="0">${t('Celá mapa', 'Whole map')}</button></div></div>
  <div class="okno-mapy" tabindex="-1"><div class="platno"><svg class="draty" aria-hidden="true"></svg>
    <div class="stred">${word}</div>
    ${M.hubs.map((h) => { const l = M.nodes.filter((x) => x.hub === h.id); return `<section class="oblast${h.skills ? ' oblast-d' : ''}" data-o="${h.id}"><h2><button type="button" class="hub">${nb(h.t[L])}</button></h2><ul>${l.map((x) => `<li><button type="button" class="uz uz-${x.k}" data-u="${x.id}">${esc(nb(x.t[L]))}</button></li>`).join('')}</ul></section>`; }).join('\n    ')}
  </div></div>
  <aside class="detail" hidden aria-live="polite"><button type="button" class="zavrit" aria-label="${t('Zavřít', 'Close')}"></button><div></div></aside>
</main>
<script type="application/json" id="mapa-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script src="${up}mapa.js" defer></script>
</body>
</html>
`;
}
