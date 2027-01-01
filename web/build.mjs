// Produktová stránka czek-ai pro GitHub Pages: česky (/) a anglicky (/en/). Bez knihoven, bez cizích požadavků kromě GitHubu (nejnovější verze).
//   node web/build.mjs [výstupní složka]   (výchozí web/dist)         obrázky: web/shots.py ze snímků tools/help-shots.js, commity: web/stats.mjs
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import { mapPage, mapCount } from './mapa.mjs'; import { guidePage, guideImages, guideCount } from './navod.mjs'; import { comparePage, homeTable } from './srovnani.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.resolve(process.argv[2] || path.join(here, 'dist')), require = createRequire(import.meta.url);
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8'), data = JSON.parse(read('data.json')), rel = JSON.parse(read('release.json')), bench = JSON.parse(read('benchmark.json')), har = JSON.parse(read('harness.json')).models[0], loops = JSON.parse(read('smycky.json')), models = JSON.parse(read('modely.json')), sit = fs.existsSync(path.join(here, 'situace.json')) ? JSON.parse(read('situace.json')) : null, rules = JSON.parse(read('pravidla.json')), logo = require('../src/logo.js');
const REPO = 'https://github.com/LukasVitek67/czek-ai-alpha', PAGE = 'https://lukasvitek67.github.io/czek-ai-alpha/';
const count = { guard: fs.readdirSync(path.join(root, 'src/guard')).filter((f) => /\.(m|c)?js$/.test(f)).length, fun: Number(/\*\*(\d+) funkcí/.exec(fs.readFileSync(path.join(root, 'docs/FUNKCE.md'), 'utf8'))[1]), skills: fs.readdirSync(path.join(root, 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory()).length, tests: fs.readdirSync(path.join(root, 'test')).filter((f) => /\.(m|c)?js$/.test(f)).length };
const local = new Set(['ollama', 'lmstudio', 'freellmapi', 'omniroute']), online = require('../src/providers.js').PROVIDERS.filter((p) => !local.has(p.id)).length;

function page(lang, kind) {
  const cs = lang === 'cs', up = cs ? '' : '../';
  const N = '\u00a0', nb = (s) => s.replace(/(^|[\s(„])([kszvouaiKSZVOUAI]) (?=\S)/g, '$1$2' + N).replace(/(\d) (?=(?:MB|s\b|dní|commit|soubor|test|služ|funkc|modul|dovedn))/g, '$1' + N).replace(/(\d\.) (?=\d)/g, '$1' + N);
  const t = (c, e) => (cs ? nb(c) : e), num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, cs ? N : ',');
  const mark = (cls = '') => { const p = logo.paths(); return `<svg class="znak ${cls}" viewBox="16 6 28 52" aria-hidden="true"><path class="znak-c" d="${p.letter}"/><path class="znak-f" d="${p.tick}"/></svg>`; };
  const word = `<span class="slovo" role="img" aria-label="czek-ai">${mark()}<span aria-hidden="true">zek-ai</span></span>`; // logo je rovnou první písmeno
  const icon = (f) => `<img src="${up}icons/${f}" alt="" width="28" height="28" loading="lazy">`;
  const shot = (name, alt, eager = false) => `<img class="snimek" data-obraz="${name}" src="${up}img/${name}.${lang}.webp" srcset="${up}img/${name}.${lang}.small.webp 840w, ${up}img/${name}.${lang}.webp 1680w" sizes="(min-width: 1000px) 62vw, 94vw" width="1680" height="1050" alt="${alt}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
  const dl = `<a class="tlacitko" data-setup href="${rel.setup.url}">${t('Stáhnout pro Windows', 'Download for Windows')}</a>`;

  // ---- graf propojení ----
  const node = (id, ic, name, role, href, cls = '') => `<${href ? `a href="${href}"` : 'div'} class="uzel ${cls}" data-n="${id}">${ic}<span><b>${name}</b><small>${role}</small></span></${href ? 'a' : 'div'}>`;
  const cluster = (id, name, role, icons) => `<div class="uzel skupina" data-n="${id}"><span><b>${name}</b><small>${role}</small></span><div class="ikony">${icons.map(([f, n]) => `<img src="${up}icons/${f}" alt="${n}" title="${n}" width="22" height="22" loading="lazy">`).join('')}</div></div>`;
  const graph = `<div class="graf" id="graf">
    <svg class="spoje" aria-hidden="true"></svg>
    <div class="ram"><span class="ram-stitek">${word}</span></div>
    ${node('ty', '', t('Ty', 'You'), t('zadání', 'your task'), '', 'uzel-ty')}
    ${node('chat', icon('opencode.svg'), 'Chat', t('postavený na OpenCode', 'built on OpenCode'), 'https://opencode.ai')}
    ${node('prohlizec', icon('si-googlechrome.svg'), t('Prohlížeč', 'Browser'), t('vidí ho i agent', 'the agent sees it too'))}
    ${node('platno', icon('figcraft.png'), t('Plátno', 'Canvas'), 'FigCraft', 'https://github.com/storytold/figcraft')}
    ${node('soubory', icon('si-git.svg'), t('Soubory a Git', 'Files and Git'), t('změny a historie', 'changes and history'))}
    ${node('t3', '', 'T3 Code', t('předloha, není součástí', 'inspiration, not included'), 'https://github.com/pingdotgg/t3code', 'uzel-predloha')}
    ${node('agent', mark(), t('Náš harness', 'Our harness'), t('jádro OpenCode a postupy z 9 dalších harnessů', 'OpenCode core, techniques from 9 other harnesses'), REPO + '/blob/main/THIRD-PARTY-NOTICES.md', 'uzel-velky')}
    ${node('pojistky', mark(), t('Pojistky', 'Safeguards'), t('kontrolují práci agenta', 'check the agent’s work'), '', 'uzel-velky')}
    ${node('zavod', mark(), t('Závod modelů', 'Model race'), t('platí první odpověď', 'first answer counts'))}
    ${node('omni', icon('omniroute.svg'), 'OmniRoute', t('klíče a limity', 'keys and limits'), 'https://github.com/diegosouzapw/OmniRoute')}
    ${node('claude', icon('claude-agent.svg'), 'Claude Code', t('od Anthropicu', 'by Anthropic'), 'https://code.claude.com')}
    ${node('codex', icon('openai.svg'), 'Codex', t('od OpenAI', 'by OpenAI'), 'https://github.com/openai/codex')}
    ${node('agy', icon('si-googlegemini.svg'), 'Antigravity', t('od Googlu', 'by Google'), 'https://antigravity.google')}
    ${node('mistni', icon('si-ollama.svg'), t('Místní server', 'Local server'), 'Ollama, LM Studio, llama.cpp', 'https://ollama.com')}
    ${cluster('zdarma', t('Open modely', 'Open models'), t(`${online} služeb`, `${online} services`), [['openrouter.svg', 'OpenRouter'], ['google.svg', 'Google AI Studio'], ['nvidia.svg', 'NVIDIA NIM'], ['groq.svg', 'Groq'], ['mistral.svg', 'Mistral'], ['huggingface.svg', 'Hugging Face'], ['zai.svg', 'Z.ai'], ['ovhcloud.svg', 'OVHcloud'], ['cerebras.svg', 'Cerebras'], ['cloudflare-workers-ai.svg', 'Cloudflare']])}
    ${cluster('predplatne', t('Tvoje předplatné', 'Your subscription'), 'Claude, ChatGPT, Google AI', [['claude-agent.svg', 'Claude'], ['openai.svg', 'ChatGPT'], ['si-googlegemini.svg', 'Gemini']])}
    ${node('pocitac', '', 'Local model', t('ve tvém počítači', 'on your computer'))}
  </div>`;
  const modes = [
    ['zdarma', t('Open modely', 'Open models'), t('Každý krok dostane víc modelů najednou a platí první dobrá odpověď.', 'Several models get each step at once and the first good answer counts.')],
    ['predplatne', t('Předplatné', 'Subscription'), t('Pracuje Claude Code, Codex nebo Antigravity v limitech tvého předplatného.', 'Claude Code, Codex or Antigravity works within the limits of your plan.')],
    ['pocitac', 'Local model', t('Pracuje model, který běží v tvém počítači.', 'The work is done by a model running on your computer.')],
  ];

  // ---- před a po ----
  const sum = (l) => l.reduce((n, r) => n + r.s, 0), oc = sum(har.oc), cz = sum(har.cz), faster = Math.round((1 - cz / oc) * 100);
  const runs = [['bugfix', t('Oprava šesti chyb', 'Fixing six bugs')], ['feature', t('Nová funkce', 'A new feature')], ['repo', t('Úkol v hotovém projektu', 'A task in a finished project')]].map(([u, n]) => { const of = (l) => l.filter((r) => r.u === u).map((r) => [r.s, r.t]); return [n, t(of(har.oc)[0][1].split('/')[1] + ' testů', of(har.oc)[0][1].split('/')[1] + ' tests'), of(har.oc), of(har.cz)]; });
  const X = (s) => 4 + (s / 90) * 92; // v procentech, osa do 90 s
  // běhy s téměř stejným časem se rozestoupí svisle, ať je vidět každý
  const near = (l, i) => l.filter(([s], j) => j < i && Math.abs(s - l[i][0]) < 2).length, dot = ([s, ok], k, what, up = 0) => `<i class="beh beh-${k}" style="left:${s ? X(s).toFixed(2) : 93}%${up ? ';margin-top:-17px' : ''}" title="${what}: ${s ? s + ' s' : t('čas vypršel', 'timed out')}${ok ? ', ' + ok + t(' testů', ' tests') : ''}"></i>`;
  const chart = `<div class="behy" role="img" aria-label="${t('Čas každého běhu v OpenCode a v czek-ai', 'Time of every run in OpenCode and in czek-ai')}">
    <div class="osa" aria-hidden="true">${[0, 30, 60, 90].map((s) => `<span style="left:${X(s).toFixed(2)}%">${s ? s + ' s' : '0'}</span>`).join('')}</div>
    ${runs.map(([n, k, a, b]) => `<div class="uloha"><h4>${n} <small>${k}</small></h4>${[['OpenCode', a, 'pred'], ['czek-ai', b, 'po']].map(([w, l, c]) => `<div class="draha"><em>${w}</em>${l.map((r, i) => dot(r, c, w, near(l, i))).join('')}</div>`).join('')}</div>`).join('')}
  </div>`;
  // zacyklený model: počet volání, než ho harness zastaví
  const LOOP = { stejne: t('Stejné čtení dokola', 'The same read again'), stridave: t('Dvě čtení na střídačku', 'Two reads in turns'), git: t('Tři příkazy gitu dokola', 'Three git commands in a circle'), zpet: t('Úprava tam a zpátky', 'An edit there and back') };
  const top = Math.max(...Object.values(loops).map((l) => l.oc.volani)), bar = (w, r, c) => `<div class="sloupec ${c}"><em>${w}</em><i style="--w:${Math.max(.02, r.volani / top).toFixed(3)}"></i><b>${r.volani}${r.konec === 'nezastavil' ? t(', nezastaví', ', never stops') : ''}</b></div>`;
  const loopChart = `<div class="smycky">${Object.entries(LOOP).filter(([k]) => loops[k]).map(([k, n]) => `<div><h4>${n}</h4>${bar('OpenCode', loops[k].oc, 'cizi')}${bar('czek-ai', loops[k].cz, 'nas')}</div>`).join('')}</div>`;

  // ---- čárky: jedna za každý commit ----
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), j = (k) => (rnd() - 0.5) * k, f = (n) => n.toFixed(1);
  const strokes = (s) => { // pětice: čtyři svislé, pátá šikmo přes ně
    const by = {}; let w = 0;
    [...s].forEach((k, i) => { const g = Math.floor(i / 5) * 34, n = i % 5; const d = n < 4 ? `M${f(g + 4 + n * 6 + j(1.6))} ${f(3 + j(2.4))}L${f(g + 4 + n * 6 + j(1.8))} ${f(21 + j(2.4))}` : `M${f(g + j(2))} ${f(17 + j(3))}L${f(g + 27 + j(2))} ${f(7 + j(3))}`; by[k] = (by[k] || '') + d; w = g + 30; });
    return { by, w };
  };
  const day = (d) => (cs ? `${Number(d.slice(8))}. ${Number(d.slice(5, 7))}.` : new Date(d + 'T12:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }));
  // Codex a Antigravity commitovaly pod účtem autora, bez podpisu. Autor (31. 12. 2026) je rozdělil napůl: střídavě d a a.
  let odd = 0; const days = data.days.map(([d, s]) => [d, s.replace(/n/g, () => (odd++ % 2 ? 'a' : 'd'))]), who = (k) => num(days.reduce((n, [, s]) => n + s.split(k).length - 1, 0));
  // nejvýš 60 čárek na řádek, delší dny se rozdělí na stejně dlouhé řádky po celých pěticích
  const tally = days.map(([d, s]) => { const rows = [], per = s.length <= 60 ? 60 : Math.ceil(s.length / Math.ceil(s.length / 60) / 5) * 5; for (let i = 0; i < s.length; i += per) rows.push(strokes(s.slice(i, i + per))); return `<li><time datetime="${d}">${day(d)}</time><div>${rows.map(({ by, w }) => `<svg viewBox="0 0 ${w} 24" width="${Math.round(w * 0.51)}" height="12" aria-hidden="true">${Object.entries(by).map(([k, p]) => `<path class="car car-${k}" d="${p}"/>`).join('')}</svg>`).join('')}</div><b>${s.length}</b></li>`; }).join('');

  const features = [
    ['local', t('Local AI jedním tlačítkem', 'Local AI with one button'), t('Vybere model podle počítače, stáhne ho a spustí.', 'Picks a model for your computer, downloads and starts it.'), t('Nastavení Lokální AI s doporučeným modelem', 'The Local AI settings with the recommended model')],
    ['predplatne', t('Předplatné, které už máš', 'The plans you already have'), t('Claude Code, Codex a Antigravity přímo v chatu.', 'Claude Code, Codex and Antigravity right in the chat.'), t('Stránka Předplatné s přihlášeným Claude a ChatGPT', 'The Subscriptions page with Claude and ChatGPT signed in')],
    ['okno', t('Výsledek vedle chatu', 'The result next to the chat'), t('Prvek ze stránky pošleš klikem do chatu.', 'Click an element to send it to the chat.'), t('czek-ai s otevřeným prohlížečem: vlevo zadání a odpověď agenta, vpravo web kavárny', 'czek-ai with the browser open: the task and the answer on the left, the cafe website on the right')],
    ['agenti', t('Víc modelů na jeden úkol', 'Several models on one task'), t('Každý ve své kopii projektu.', 'Each in its own copy of the project.'), t('Panel Agenti s vybraným modelem Opus 5.6 a GPT-6.3 Astra', 'The Agents panel with Opus 5.6 and GPT-6.3 Astra selected')],
    ['zmeny', t('Změny řádek po řádku', 'Changes line by line'), t('Poznámka k řádku jde rovnou agentovi.', 'A note on a line goes straight to the agent.'), t('Panel Změny s přidanými a smazanými řádky', 'The Changes panel with added and removed lines')],
    ['git', t('Git bez příkazů', 'Git without commands'), t('Commity, větve, worktree i pull requesty.', 'Commits, branches, worktrees and pull requests.'), t('Panel Správa verzí se změněnými soubory', 'The Source control panel with changed files')],
    ['vyuziti', t('Kolik ti ještě zbývá', 'How much you have left'), t('Limity všech modelů a předplatných.', 'Limits of all models and plans.'), t('Stránka Využití s modely a zbytkem předplatného', 'The Usage page with models and the rest of the plan')],
  ];
  const tasks = Object.values(bench.tasks).reduce((a, b) => a + b), ctx = { t, num, online, REPO, PAGE, bench, models, har, loops, sit, rules, dl };
  const title = t('czek-ai: all-in-one AI hub', 'czek-ai: the all-in-one AI hub'), desc = t(`Open modely, local AI, Claude, ChatGPT a Gemini v jedné appce. Harness, který se stejným modelem potřebuje o ${faster} % méně času než OpenCode. Open source, Windows.`, `Open models, local AI, Claude, ChatGPT and Gemini in one app. A harness that needs ${faster}% less time than OpenCode with the same model. Open source, Windows.`);

  // ---- hlavička a patička společné pro úvod a podstránky; k = null je úvodní stránka ----
  const DIR = { navod: ['navod/', 'guide/'], srovnani: ['srovnani/', 'comparison/'], mapa: ['mapa/', 'map/'] }, sub = (k) => DIR[k][cs ? 0 : 1];
  const strip = (k) => { const home = k ? '../' : '', link = (x, n) => `<a href="${home}${sub(x)}"${k === x ? ' aria-current="page"' : ''}>${n}</a>`; return `<a class="preskocit" href="#obsah">${t('Přejít na obsah', 'Skip to content')}</a>
<header class="lista"><div><a class="jmeno" href="${home || '#'}"${k ? ` aria-label="${t('czek-ai, úvodní stránka', 'czek-ai, home page')}"` : ''}>${word}</a>
  <nav aria-label="${t('Stránky', 'Pages')}">${[['funkce', t('Funkce', 'Features')], ['slozeni', t('Architektura', 'Architecture')], ['vyvoj', t('Vývoj', 'Development')]].map(([a, n]) => `<a class="kotva" href="${home}#${a}">${n}</a>`).join('')}${link('srovnani', t('Podrobné srovnání', 'Advanced comparison'))}${link('navod', t('Návod', 'Guide'))}${link('mapa', t('Mapa', 'Map'))}</nav>
  <span class="lista-konec"><a href="${REPO}">GitHub</a><a href="${k ? (cs ? '../en/' : '../../') + DIR[k][cs ? 1 : 0] : cs ? 'en/' : '../'}" lang="${cs ? 'en' : 'cs'}" hreflang="${cs ? 'en' : 'cs'}">${cs ? 'English' : 'Česky'}</a></span></div></header>`; };
  const foot = `<footer><div><p>${t('Nezávislý projekt pod licencí MIT. Názvy a znaky patří svým vlastníkům, kteří czek-ai neprovozují ani nepodporují. S T3 Tools, Inc. není nijak spojené.', 'An independent project under the MIT licence. Names and marks belong to their owners, who neither run nor endorse czek-ai. Not affiliated with T3 Tools, Inc.')}</p>
  <nav aria-label="${t('Odkazy', 'Links')}"><a href="${REPO}/issues">${t('Nahlásit chybu', 'Report a problem')}</a><a href="${REPO}/blob/main/THIRD-PARTY-NOTICES.md">${t('Použité projekty a licence', 'Projects used and licences')}</a></nav></div></footer>`;
  const shell = ({ kind: k, title, desc, css, js, main, dark }) => { const u = up + '../'; return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}"><meta name="theme-color" content="${dark ? '#1b1c1e' : '#f2b632'}">
<link rel="canonical" href="${PAGE}${cs ? '' : 'en/'}${sub(k)}"><link rel="alternate" hreflang="cs" href="${PAGE}${DIR[k][0]}"><link rel="alternate" hreflang="en" href="${PAGE}en/${DIR[k][1]}">
<meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${PAGE}img/nahled.${lang}.png"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${u}icons/czek.svg" type="image/svg+xml"><link rel="preload" href="${u}fonts/special-gothic-lat.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${u}style.css">${css.map((f) => `<link rel="stylesheet" href="${u}${f}">`).join('')}
</head>
<body${dark ? ' class="tmava"' : ''}>
${strip(k)}
${main}
${foot}
${js.map((f) => `<script src="${u}${f}" defer></script>`).join('')}
</body>
</html>
`; };
  if (kind === 'mapa') return mapPage(lang, { t, num, word, REPO, PAGE });
  if (kind === 'navod') return guidePage(lang, { ...ctx, shell });
  if (kind === 'srovnani') return comparePage(lang, { ...ctx, shell });
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta name="theme-color" content="#f2b632">
<link rel="canonical" href="${PAGE}${cs ? '' : 'en/'}">
<link rel="alternate" hreflang="cs" href="${PAGE}"><link rel="alternate" hreflang="en" href="${PAGE}en/"><link rel="alternate" hreflang="x-default" href="${PAGE}en/">
<meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${PAGE}img/nahled.${lang}.png"><meta property="og:url" content="${PAGE}${cs ? '' : 'en/'}"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${up}icons/czek.svg" type="image/svg+xml">
<link rel="preload" href="${up}fonts/special-gothic-lat.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${up}style.css">
</head>
<body>
${strip(null)}
<main id="obsah">
<section class="uvod"><div>
  <div class="uvod-text"><h1>All-in-one<br>AI hub</h1>
    <ul>
      <li>${t('<b>Nejlepší harness*</b> pro open modely', '<b>The best harness*</b> for open models')}</li>
      <li>${t('<b>Local AI</b> jedním tlačítkem', '<b>Local AI</b> with one button')}</li>
      <li>${t('<b>Claude, ChatGPT a Gemini</b> na tvoje předplatné', '<b>Claude, ChatGPT and Gemini</b> on your own plan')}</li>
      <li>${t(`<b>${online} AI služeb</b>, po limitu naskočí další`, `<b>${online} AI services</b>, the next one takes over after a limit`)}</li>
      <li>${t('<b>Prohlížeč, plátno, Git a terminál</b> v jednom okně', '<b>Browser, canvas, Git and terminal</b> in one window')}</li>
    </ul>
    ${dl}<small>v<span data-verze>${rel.version}</span>, open source</small></div>
  ${shot('okno', features.find((x) => x[0] === 'okno')[3], true)}
  <p class="hvezda">${t('* Konceptem a podle našich reálných testů.', '* By design and in our own real-world tests.')}</p>
</div></section>

<section class="harness" id="harness"><div>
  <h2>${t('Nejlepší harness pro open modely', 'The best harness for open models')}</h2>
  <div><h3>${t('Zacyklený model', 'A looping model')}</h3><p>${t('Volání, než ho harness zastaví (limit 8 minut).', 'Calls before the harness stops it (8-minute limit).')} <a href="https://github.com/anomalyco/opencode/issues/59339">${t('Skutečný případ z OpenCode', 'A real case from OpenCode')}</a>${t(': 200 volání, 87 minut.', ': 200 calls, 87 minutes.')}</p>${loopChart}</div>
  <div><h3>${t(`Stejný model, o ${faster} % méně času`, `Same model, ${faster}% less time`)}</h3><p>${har.name}, ${t(`${har.oc.length} dvojic běhů: ${oc} s v OpenCode, ${cz} s v czek-ai. Všechny testy prošly v obou.`, `${har.oc.length} pairs of runs: ${oc} s in OpenCode, ${cz} s in czek-ai. All tests passed in both.`)}</p>${chart}</div>
</div></section>

<section class="srovnani" id="srovnani"><div>
  <h2>${t('Proti ostatním', 'Against the others')}</h2>
  ${homeTable(ctx, bench)}
  <p class="pozn">${bench.czek ? t(`Skóre: ${bench.model}, stejných ${tasks} úloh. czek-ai náš běh (1 pokus), ostatní <a href="${bench.source}">Harness Leaderboard</a> (3 pokusy). `, `Scores: ${bench.model}, the same ${tasks} tasks. czek-ai: our run (1 attempt), others: <a href="${bench.source}">Harness Leaderboard</a> (3 attempts). `) : ''}${t('Podle zdrojáků a dokumentace z 1. 1. 2027.', 'According to source code and documentation, 1 January 2027.')}</p>
  <p class="dalsi"><a href="${sub('srovnani')}">${t('Podrobné srovnání harnessů a modelů', 'Advanced comparison of harnesses and models')}</a></p>
</div></section>

<section class="funkce" id="funkce"><div>
  <h2>${t('Co czek-ai umí', 'What czek-ai can do')}</h2>
  <div class="prohlidka">
    <div><div class="seznam" role="radiogroup" aria-label="${t('Vyber funkci', 'Choose a feature')}">${features.map(([id, h, p], i) => `<label><input type="radio" name="funkce" value="${id}"${i ? '' : ' checked'}><b>${h}</b><span>${p}</span></label>`).join('')}</div>
    <p class="dalsi"><a href="${cs ? 'mapa/' : 'map/'}">${t(`Celá mapa: ${mapCount} věcí a jak na sebe navazují`, `The whole map: ${mapCount} things and how they connect`)}</a></p><p class="dalsi"><a href="${sub('navod')}">${t(`Návod s obrázky: ${guideCount} krátkých stránek`, `Picture guide: ${guideCount} short pages`)}</a></p></div>
    <div class="obrazy">${features.map(([id, , , alt]) => shot(id, alt)).join('')}</div>
  </div>
</div></section>

<section class="slozeni" id="slozeni"><div>
  <h2>${t('Z čeho se czek-ai skládá', 'What czek-ai is made of')}</h2>
  <div class="cesta"><div class="volby" role="group" aria-label="${t('S čím má agent pracovat', 'What the agent should work with')}">${modes.map(([id, n], i) => `<button type="button" data-cesta="${id}" aria-pressed="${!i}">${n}</button>`).join('')}</div>
  <div class="popisy">${modes.map(([id, , p], i) => `<p data-popis="${id}"${i ? ' hidden' : ''}>${p}</p>`).join('')}</div></div>
  ${graph}
</div></section>

<section class="vyvoj" id="vyvoj"><div>
  <div class="hlava"><h2><span>${num(data.total)}</span> ${t(`commitů za ${data.span} dní`, `commits in ${data.span} days`)}</h2></div>
  <ul class="legenda"><li>${t('Čárka je commit:', 'A stroke is a commit:')}</li>${[['c', 'Claude'], ['d', 'ChatGPT'], ['a', 'Antigravity'], ['s', t('lokální Qwen', 'local Qwen')]].map(([k, n]) => `<li><i class="vz vz-${k}"></i>${k === 'd' || k === 'a' ? '~' + Math.round(days.reduce((n, [, s]) => n + s.split(k).length - 1, 0) / 10) * 10 : who(k)} ${n}</li>`).join('')}</ul>
  <ol class="carky">${tally}</ol>
</div></section>

<section class="stahnout" id="stahnout"><div>
  <div><h2>${t('Stáhnout czek-ai', 'Download czek-ai')}</h2>${dl}<p><a data-portable href="${rel.portable.url}">${t('Bez instalace', 'Without installation')}</a>, <a href="${REPO}/releases">${t('starší verze', 'older versions')}</a>, <a href="${REPO}">${t('zdrojový kód', 'source code')}</a></p></div>
  <div><p>${t('Windows 11, bez práv správce.', 'Windows 11, no administrator rights.')}</p><p>${t('Instalátor zatím není podepsaný, Windows ukáže varování.', 'The installer is not signed yet, Windows shows a warning.')}</p><p>${t('Alfa: projekty si zálohuj.', 'Alpha: back up your projects.')}</p></div>
</div></section>
</main>
${foot}
<script src="${up}app.js" defer></script>
</body>
</html>
`;
}
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'en'), { recursive: true });
for (const d of ['icons', 'img', 'fonts']) fs.cpSync(path.join(here, d), path.join(out, d), { recursive: true });
guideImages(out); for (const f of ['style.css', 'app.js', 'mapa.css', 'mapa.js', 'navod.css', 'navod.js', 'srovnani.css']) fs.copyFileSync(path.join(here, f), path.join(out, f));
const p = logo.paths(); fs.writeFileSync(path.join(out, 'icons', 'czek.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#1b1c1e"/><path fill="#fff" d="${p.letter}"/><path fill="#f2b632" d="${p.tick}"/></svg>`);
fs.writeFileSync(path.join(out, 'index.html'), page('cs')); fs.writeFileSync(path.join(out, 'en', 'index.html'), page('en')); fs.writeFileSync(path.join(out, '.nojekyll'), '');
for (const [lang, dir, kind] of [['cs', 'mapa', 'mapa'], ['en', 'en/map', 'mapa'], ['cs', 'navod', 'navod'], ['en', 'en/guide', 'navod'], ['cs', 'srovnani', 'srovnani'], ['en', 'en/comparison', 'srovnani']]) { fs.mkdirSync(path.join(out, dir), { recursive: true }); fs.writeFileSync(path.join(out, dir, 'index.html'), page(lang, kind)); }
console.log('web →', out, count, 'služeb', online, 'index', Math.round(fs.statSync(path.join(out, 'index.html')).size / 1024) + ' kB');
