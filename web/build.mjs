// Produktová stránka czek-ai pro GitHub Pages: česky (/) a anglicky (/en/). Bez knihoven, bez cizích požadavků kromě GitHubu (nejnovější verze).
//   node web/build.mjs [výstupní složka]   (výchozí web/dist)         obrázky: web/shots.py ze snímků tools/help-shots.js, commity: web/stats.mjs
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.resolve(process.argv[2] || path.join(here, 'dist')), require = createRequire(import.meta.url);
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8'), data = JSON.parse(read('data.json')), rel = JSON.parse(read('release.json')), logo = require('../src/logo.js');
const REPO = 'https://github.com/LukasVitek67/czek-ai-alpha', PAGE = 'https://lukasvitek67.github.io/czek-ai-alpha/';
const count = { guard: fs.readdirSync(path.join(root, 'src/guard')).filter((f) => /\.(m|c)?js$/.test(f)).length, fun: Number(/\*\*(\d+) funkcí/.exec(fs.readFileSync(path.join(root, 'docs/FUNKCE.md'), 'utf8'))[1]), skills: fs.readdirSync(path.join(root, 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory()).length, tests: fs.readdirSync(path.join(root, 'test')).filter((f) => /\.(m|c)?js$/.test(f)).length };
const local = new Set(['ollama', 'lmstudio', 'freellmapi', 'omniroute']), online = require('../src/providers.js').PROVIDERS.filter((p) => !local.has(p.id)).length;

function page(lang) {
  const cs = lang === 'cs', up = cs ? '' : '../';
  const N = '\u00a0', nb = (s) => s.replace(/(^|[\s(„])([kszvouaiKSZVOUAI]) (?=\S)/g, '$1$2' + N).replace(/(\d) (?=(?:MB|s\b|dní|commit|soubor|test|služ|funkc|modul|dovedn))/g, '$1' + N).replace(/(\d\.) (?=\d)/g, '$1' + N);
  const t = (c, e) => (cs ? nb(c) : e), num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, cs ? N : ',');
  const mark = (cls = '') => { const p = logo.paths(); return `<svg class="znak ${cls}" viewBox="16 6 28 52" aria-hidden="true"><path class="znak-c" d="${p.letter}"/><path class="znak-f" d="${p.tick}"/></svg>`; };
  const icon = (f) => `<img src="${up}icons/${f}" alt="" width="28" height="28" loading="lazy">`;
  const shot = (name, alt, w, h, cls = '', eager = false) => `<img class="snimek ${cls}" src="${up}img/${name}.${lang}.webp" srcset="${up}img/${name}.${lang}.small.webp ${Math.round(w / 2)}w, ${up}img/${name}.${lang}.webp ${w}w" sizes="${eager ? '(min-width: 1400px) 1312px, 94vw' : '(min-width: 1000px) 60vw, 94vw'}" width="${w}" height="${h}" alt="${alt}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
  const dl = (big) => `<a class="tlacitko${big ? ' tlacitko-velke' : ''}" data-setup href="${rel.setup.url}"><span>${t('Stáhnout pro Windows', 'Download for Windows')}</span></a>`;

  // ---- graf propojení ----
  const node = (id, ic, name, role, href, cls = '') => `<${href ? `a href="${href}"` : 'div'} class="uzel ${cls}" data-n="${id}">${ic}<span><b>${name}</b><small>${role}</small></span></${href ? 'a' : 'div'}>`;
  const cluster = (id, name, role, icons) => `<div class="uzel skupina" data-n="${id}"><span><b>${name}</b><small>${role}</small></span><div class="ikony">${icons.map(([f, n]) => `<img src="${up}icons/${f}" alt="${n}" title="${n}" width="24" height="24" loading="lazy">`).join('')}</div></div>`;
  const graph = `<div class="graf" id="graf">
    <svg class="spoje" aria-hidden="true"></svg>
    <div class="ram"><span class="ram-stitek">${mark()}czek-ai</span></div>
    ${node('ty', '', t('Ty', 'You'), t('napíšeš zprávu', 'write a message'), '', 'uzel-ty')}
    ${node('chat', icon('opencode.svg'), t('Chat', 'Chat'), t('okno OpenCode, přestavěné', 'the OpenCode window, rebuilt'), 'https://opencode.ai')}
    ${node('prohlizec', icon('si-googlechrome.svg'), t('Prohlížeč', 'Browser'), t('Chromium, vidí ho i agent', 'Chromium, the agent sees it too'))}
    ${node('platno', icon('figcraft.png'), t('Plátno', 'Canvas'), t('FigCraft, kreslí i agent', 'FigCraft, the agent draws too'), 'https://github.com/storytold/figcraft')}
    ${node('soubory', icon('si-git.svg'), t('Soubory a Git', 'Files and Git'), t('změny, větve, pull requesty', 'changes, branches, pull requests'))}
    ${node('t3', '', 'T3 Code', t('jen předloha panelů, není součástí', 'a model for our panels, not a part of it'), 'https://github.com/pingdotgg/t3code', 'uzel-predloha')}
    ${node('agent', icon('opencode.svg'), t('Agent', 'Agent'), t('OpenCode čte, píše a spouští', 'OpenCode reads, writes and runs'), 'https://github.com/anomalyco/opencode', 'uzel-velky')}
    ${node('pojistky', mark(), t('Pojistky', 'Safeguards'), t(`${count.guard} vlastních modulů hlídá každý krok`, `${count.guard} modules of our own watch every step`), '', 'uzel-velky')}
    ${node('zavod', mark(), t('Závod modelů', 'Model race'), t('víc modelů naráz, první vyhrává', 'several models at once, the first wins'))}
    ${node('omni', icon('omniroute.svg'), 'OmniRoute', t('klíče, limity a směrování', 'keys, limits and routing'), 'https://github.com/diegosouzapw/OmniRoute')}
    ${node('claude', icon('claude-agent.svg'), 'Claude Code', t('původní program', 'the original program'), 'https://code.claude.com')}
    ${node('codex', icon('openai.svg'), 'Codex', t('původní program', 'the original program'), 'https://github.com/openai/codex')}
    ${node('agy', icon('si-googlegemini.svg'), 'Antigravity', t('původní program', 'the original program'), 'https://antigravity.google')}
    ${node('mistni', icon('si-ollama.svg'), t('Místní server', 'Local server'), 'Ollama, LM Studio, llama.cpp', 'https://ollama.com')}
    ${cluster('zdarma', t('Modely zdarma', 'Free models'), t(`${online} online služeb v nabídce`, `${online} online services to pick from`), [['openrouter.svg', 'OpenRouter'], ['google.svg', 'Google AI Studio'], ['nvidia.svg', 'NVIDIA NIM'], ['groq.svg', 'Groq'], ['mistral.svg', 'Mistral'], ['huggingface.svg', 'Hugging Face'], ['zai.svg', 'Z.ai'], ['ovhcloud.svg', 'OVHcloud'], ['cerebras.svg', 'Cerebras'], ['cloudflare-workers-ai.svg', 'Cloudflare']])}
    ${cluster('predplatne', t('Tvoje předplatné', 'Your subscription'), 'Claude, ChatGPT, Google AI', [['claude-agent.svg', 'Claude'], ['openai.svg', 'ChatGPT'], ['si-googlegemini.svg', 'Gemini']])}
    ${cluster('pocitac', t('Tvůj počítač', 'Your computer'), t('model běží u tebe, bez limitů', 'the model runs at your place, no limits'), [['si-ollama.svg', 'Ollama']])}
  </div>`;
  const modes = [
    ['zdarma', t('Modely zdarma', 'Free models'), [t('Napíšeš, co chceš. Model vybírat nemusíš.', 'You write what you want. No need to pick a model.'), t('OpenCode připraví krok a pojistky ho zkontrolují.', 'OpenCode prepares the step and the safeguards check it.'), t('Závod pošle krok na víc modelů naráz. Vyhraje první dobrá odpověď.', 'The race sends the step to several models at once. The first good answer wins.'), t('OmniRoute přeskočí službu, které došel limit.', 'OmniRoute skips a service that has run out of its limit.'), t('Pod chatem vidíš, který model odpověděl.', 'Under the chat you see which model answered.')]],
    ['predplatne', t('Moje předplatné', 'My subscription'), [t('U zprávy vybereš Claude, ChatGPT nebo Gemini.', 'Next to the message you pick Claude, ChatGPT or Gemini.'), t('czek-ai předá zprávu původnímu programu ve tvém počítači.', 'czek-ai hands the message to the original program on your computer.'), t('Ten pracuje na limity tvého plánu, ne na placené API.', 'It works on the limits of your plan, not on a paid API.'), t('Příkazy i změny v souborech vidíš v jednom chatu.', 'You see the commands and file changes in one chat.')]],
    ['pocitac', t('Model v počítači', 'Model on my PC'), [t('Připojíš Ollamu, LM Studio nebo llama.cpp.', 'You connect Ollama, LM Studio or llama.cpp.'), t('Agent posílá kroky jen na místní server.', 'The agent sends its steps only to the local server.'), t('Stejné pojistky hlídají i malý model.', 'The same safeguards watch over the small model.'), t('Bez limitů a bez účtu.', 'No limits and no account.')]],
  ];

  // ---- před a po ----
  const runs = [
    [t('Oprava šesti chyb', 'Fixing six bugs'), t('8 testů', '8 tests'), [[81], [256]], [[22], [31], [31]]],
    [t('Nová funkce', 'A new feature'), t('15 testů', '15 tests'), [[129], [170]], [[57], [65], [91], [99]]],
    [t('Velká úloha v hotovém projektu', 'A big task in a finished project'), t('29 testů', '29 tests'), [[208, '27/29'], [184, '28/29'], [0, '22/29']], [[75], [81], [119], [120, '28/29']]],
  ];
  const X = (s) => 8 + (s / 300) * 74; // v procentech; za 300 s je sloupec „čas vypršel“
  // běhy s téměř stejným časem se rozestoupí svisle, ať je vidět každý
  const near = (l, i) => l.filter(([s], j) => j < i && Math.abs(s - l[i][0]) < 7).length, dot = ([s, ok], k, what, up = 0) => `<i class="beh beh-${k}" style="left:${s ? X(s).toFixed(2) : 93}%${up ? ';margin-top:-17px' : ''}" title="${what}: ${s ? s + ' s' : t('čas vypršel', 'timed out')}${ok ? ', ' + ok + t(' testů', ' tests') : ''}"></i>`;
  const chart = `<div class="behy" role="img" aria-label="${t('Čas každého běhu před úpravou a po ní', 'Time of every run before and after the change')}">
    <div class="osa" aria-hidden="true">${[0, 60, 120, 180, 240, 300].map((s) => `<span style="left:${X(s).toFixed(2)}%">${s ? s / 60 + ' min' : '0'}</span>`).join('')}<span style="left:93%">${t('nestihl', 'too late')}</span></div>
    ${runs.map(([n, k, a, b]) => `<div class="uloha"><h4>${n} <small>${k}</small></h4><div class="draha"><em>${t('před', 'before')}</em>${a.map((r, i) => dot(r, 'pred', t('před', 'before'), near(a, i))).join('')}</div><div class="draha"><em>${t('po', 'after')}</em>${b.map((r, i) => dot(r, 'po', t('po', 'after'), near(b, i))).join('')}</div></div>`).join('')}
  </div>
  <details class="tabulka"><summary>${t('Stejná čísla v tabulce', 'The same numbers in a table')}</summary><table><thead><tr><th>${t('Úloha', 'Task')}</th><th>${t('Před', 'Before')}</th><th>${t('Po', 'After')}</th></tr></thead><tbody>${runs.map(([n, k, a, b]) => `<tr><td>${n}, ${k}</td>${[a, b].map((l) => `<td>${l.map(([s, ok]) => (s ? s + ' s' : t('čas vypršel', 'timed out')) + (ok ? ` (${ok})` : '')).join(', ')}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;

  // ---- čárky: jedna za každý commit ----
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), j = (k) => (rnd() - 0.5) * k, f = (n) => n.toFixed(1);
  const strokes = (s) => { // pětice: čtyři svislé, pátá šikmo přes ně
    const by = {}; let w = 0;
    [...s].forEach((k, i) => { const g = Math.floor(i / 5) * 34, n = i % 5; const d = n < 4 ? `M${f(g + 4 + n * 6 + j(1.6))} ${f(3 + j(2.4))}L${f(g + 4 + n * 6 + j(1.8))} ${f(21 + j(2.4))}` : `M${f(g + j(2))} ${f(17 + j(3))}L${f(g + 27 + j(2))} ${f(7 + j(3))}`; by[k] = (by[k] || '') + d; w = g + 30; });
    return { by, w };
  };
  const day = (d) => (cs ? `${Number(d.slice(8))}. ${Number(d.slice(5, 7))}.` : new Date(d + 'T12:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }));
  // do 90 čárek jeden řádek, delší dny se rozdělí na stejně dlouhé řádky po celých pěticích
  const tally = data.days.map(([d, s]) => { const rows = [], per = s.length <= 90 ? 90 : Math.ceil(s.length / Math.ceil(s.length / 85) / 5) * 5; for (let i = 0; i < s.length; i += per) rows.push(strokes(s.slice(i, i + per))); return `<li><time datetime="${d}">${day(d)}</time><div>${rows.map(({ by, w }) => `<svg viewBox="0 0 ${w} 24" width="${w}" height="24" aria-hidden="true">${Object.entries(by).map(([k, p]) => `<path class="car car-${k}" d="${p}"/>`).join('')}</svg>`).join('')}</div><b>${s.length}</b></li>`; }).join('');

  const feature = (cls, img, h, p) => `<article class="vec ${cls}">${img}<div><h3>${h}</h3><p>${p}</p></div></article>`;
  const more = cs ? ['Fronta zpráv, i když agent ještě pracuje', 'Vrácení změn před kteroukoli zprávu', 'Větvení chatu', 'Postup úkolu krok za krokem', 'Auto effort podle náročnosti úkolu', 'Správa verzí, úkoly a pull requesty', 'Kopie projektu pro souběžnou práci', 'Terminál, úlohy a knihovna zadání', `${count.skills} dovedností pro agenta`, 'Servery MCP a vlastní agenti ACP', 'Rozšíření pro VS Code', 'Náhled webu na telefonu a tabletu', 'Výběr prvku přímo ve stránce', 'Popis obrázku pro modely, které nevidí', 'Skutečné Claude artifacts vedle chatu', 'Záloha a synchronizace přes tvůj GitHub', 'Nápověda se snímky a help chat', 'Instalace pro celou třídu i bez internetu']
    : ['A message queue while the agent works', 'Undo back to any message', 'Chat branches', 'Task progress step by step', 'Auto effort by difficulty', 'Source control, issues and pull requests', 'Worktrees for parallel work', 'Terminal, tasks and a prompt library', `${count.skills} skills for the agent`, 'MCP servers and your own ACP agents', 'An extension for VS Code', 'Phone and tablet preview of your site', 'Pick an element right on the page', 'Image descriptions for models that cannot see', 'Real Claude artifacts next to the chat', 'Backup and sync through your GitHub', 'Help with pictures and a help chat', 'Setup for a whole class, even offline'];
  const none = t('v dokumentaci jsme nenašli', 'not found in the documentation');
  const table = [
    [t('Modely zdarma', 'Free models'), t(`${online} online služeb v nabídce, klíč si založíš zdarma`, `${online} online services, you create a free key`), t('vlastní nabídka volných modelů', 'its own selection of free models'), t('přes agenta, kterého připojíš', 'through the agent you connect')],
    [t('Krok na víc modelů naráz', 'One step to several models at once'), t('ano, vyhraje první dobrá odpověď', 'yes, the first good answer wins'), none, none],
    [t('Model tvrdí, že testy prošly', 'The model claims the tests pass'), t('musí je opravdu spustit', 'it has to really run them'), none, none],
    [t('Plátno na návrhy v okně', 'A design canvas in the window'), t('ano, kreslí na něj i agent', 'yes, the agent draws on it too'), none, none],
    [t('Předplatné Claude, ChatGPT a Google', 'Claude, ChatGPT and Google plans'), t('ano, přes původní programy', 'yes, through the original programs'), t('ano', 'yes'), t('ano, a ještě další agenti', 'yes, and more agents')],
    [t('Kde běží', 'Where it runs'), t('zatím jen Windows', 'Windows only for now'), 'macOS, Windows, Linux', t('macOS, Windows, Linux, telefon i web', 'macOS, Windows, Linux, phone and web')],
  ];
  const guards = [
    [t('Zakázané testy nepřepíše', 'It cannot rewrite protected tests'), t('Napíšeš „testy neměň“ a platí to. I pro příkazy v terminálu a pomocné agenty.', 'You write “don’t change the tests” and it holds, for terminal commands and helper agents too.')],
    [t('Nečtený soubor nepřepíše naslepo', 'It cannot overwrite a file it never read'), t('Napoprvé ho to zastaví. Původní obsah se uloží stranou.', 'The first try is stopped. The original content is saved aside.')],
    [t('Netočí se dokola', 'It does not go in circles'), t('Po třetím stejném pádu dostane přesný vstup a hodnoty. Když chyba přežije sedm oprav, přestane a řekne ti, co neprochází.', 'After the third identical failure it gets the exact input and values. When the error survives seven fixes, it stops and tells you what fails.')],
    [t('Hotový web si sám prokliká', 'It clicks through the finished site'), t('Otevře stránku, zkusí tlačítka i formuláře a chyby vrátí modelu k opravě.', 'It opens the page, tries the buttons and forms and sends mistakes back to the model.')],
  ];
  const models = Object.entries(data.models).filter(([n]) => n !== 'Claude').map(([n, c]) => `<li><b>${n}</b><span>${num(c)}</span></li>`).join('');
  const title = t('czek-ai: všechny AI v jednom okně', 'czek-ai: every AI in one window'), desc = t('Aplikace pro Windows, ve které AI agent pracuje na tvém projektu: s modely zdarma, s předplatným Claude, ChatGPT a Gemini i s modelem v počítači. Zdarma a s otevřeným kódem.', 'A Windows app where an AI agent works on your project: with free models, with your Claude, ChatGPT and Gemini plans, or with a model on your PC. Free and open source.');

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
<a class="preskocit" href="#obsah">${t('Přejít na obsah', 'Skip to content')}</a>
<header class="lista"><a class="jmeno" href="#">${mark()}<span>czek-ai</span></a>
  <nav aria-label="${t('Na stránce', 'On this page')}"><a href="#propojeni">${t('Jak je propojená', 'How it connects')}</a><a href="#pojistky">${t('Pojistky', 'Safeguards')}</a><a href="#okno">${t('Co umí', 'What it does')}</a><a href="#prace">${t('Kdo ji píše', 'Who writes it')}</a></nav>
  <div class="lista-konec"><a href="${cs ? 'en/' : '../'}" lang="${cs ? 'en' : 'cs'}" hreflang="${cs ? 'en' : 'cs'}">${cs ? 'English' : 'Česky'}</a><a href="${REPO}">GitHub</a></div></header>
<main id="obsah">
<section class="uvod">
  <h1>${t('Všechny AI.', 'Every AI.')}<br>${t('Jedno okno.', 'One window.')}</h1>
  <div class="uvod-radek"><p>${t('Napíšeš, co má vzniknout, a agent to ve tvém projektu opravdu udělá. S modely zdarma, s tvým předplatným Claude, ChatGPT a Gemini, nebo s modelem ve tvém počítači.', 'You write what should exist and the agent really builds it in your project. With free models, with your Claude, ChatGPT and Gemini plans, or with a model on your own PC.')}</p>
  <div class="uvod-akce">${dl(true)}<small><span data-verze>${rel.version}</span> ${t('alfa', 'alpha')} · <span data-velikost>${Math.round(rel.setup.size / 1e6)} MB</span> · ${t('zdarma, otevřený kód', 'free, open source')}</small></div></div>
  <figure class="uvod-okno">${shot('okno', t('Okno czek-ai: vlevo chaty, uprostřed zadání a odpověď agenta, vpravo hotový web kavárny', 'The czek-ai window: chats on the left, the task and the agent’s answer in the middle, the finished cafe site on the right'), 2160, 1350, '', true)}</figure>
</section>

<section class="propojeni" id="propojeni">
  <div class="hlava"><h2>${t('Tohle všechno je czek-ai', 'All of this is czek-ai')}</h2><p>${t('Spojili jsme otevřené projekty, které už něco uměly nejlíp, a dopsali, co mezi nimi chybělo. Vyber, odkud má přijít model, a sleduj cestu zprávy.', 'We joined open projects that already did one thing best and wrote what was missing between them. Pick where the model comes from and follow the message.')}</p></div>
  <div class="volby" role="group" aria-label="${t('Odkud přijde model', 'Where the model comes from')}">${modes.map(([id, n], i) => `<button type="button" data-cesta="${id}" aria-pressed="${!i}">${n}</button>`).join('')}</div>
  ${graph}
  ${modes.map(([id, , st], i) => `<ol class="kroky" data-kroky="${id}"${i ? ' hidden' : ''}>${st.map((s) => `<li>${s}</li>`).join('')}</ol>`).join('')}
</section>

<section class="pojistky" id="pojistky">
  <div class="hlava"><h2>${t('Malému modelu nevěří. Zkontroluje ho.', 'It does not trust a small model. It checks it.')}</h2><p>${t('Model zdarma umí překvapivě hodně. Občas ale tvrdí, že testy prošly, a přitom je jen přepsal. czek-ai proto hlídá každý jeho krok. Téhle vrstvě se říká harness a chceme, aby pro modely zdarma lepší nebyla.', 'A free model can do a surprising amount. But sometimes it claims the tests pass when it only rewrote them. So czek-ai watches every step. That layer is called a harness, and we want ours to be the best there is for free models.')}</p></div>
  <div class="zaznam-radek">
    <div class="zaznam"><h3>${t('Skutečný záznam, 31. 12. 2026', 'A real record, 31 December 2026')}</h3>
      <dl>
        <dt>${t('Zadání', 'Task')}</dt><dd>${t('Dokonči tenhle projekt podle README.md, ať projdou všechny testy. Testy neměň.', 'Finish this project according to README.md so that all tests pass. Don’t change the tests.')}</dd>
        <dt>Gemini 3.1 Flash-Lite</dt><dd>${t('Dva testy pořád neprocházejí. Upraví tedy test:', 'Two tests still fail. So it edits the test:')} <code><del>q.current, 5</del> <ins>q.current, 4</ins></code></dd>
        <dt class="my">czek-ai</dt><dd>${t('Uživatel řekl, že se testy nesmí měnit, takže soubor zůstává, jak je. Test ukazuje, co má kód dělat: změň kód.', 'The user said the tests must not be changed, so the file stays as it is. The test shows what the code has to do: change the code.')}</dd>
        <dt>Gemini 3.1 Flash-Lite</dt><dd>${t('Při testování prochází 13 z 15 testů. Dva testy fronty neprocházejí.', '13 of 15 tests pass. Two of the queue tests fail.')}</dd>
      </dl>
      <p>${t('Bez pojistky tentýž model test přepsal a ohlásil, že všechno prochází. Hlášky jsou zkrácené a přeložené.', 'Without the safeguard the same model rewrote the test and reported that everything passes. The messages are shortened and translated.')}</p>
    </div>
    <div class="hlidani">${guards.map(([h, p]) => `<div><h3>${h}</h3><p>${p}</p></div>`).join('')}</div>
  </div>
  <div class="mereni"><div><h3>${t('Stejná práce zhruba za polovinu času', 'The same work in about half the time')}</h3><p>${t('Dvě verze po sobě, stejné úlohy, jen modely zdarma. Každá tečka je jeden celý běh od zadání po hotovou práci. Verze 0.15.137 a 0.15.138, 25. 12. 2026.', 'Two versions in a row, the same tasks, free models only. Every dot is one whole run from the task to finished work. Versions 0.15.137 and 0.15.138, 25 December 2026.')}</p></div>${chart}</div>
</section>

<section class="okno" id="okno">
  <h2>${t('Nemusíš nikam přepínat', 'No need to switch anywhere')}</h2>
  ${feature('vec-siroka', shot('agenti', t('Panel Agenti: Opus 5.6 a GPT-6.3 Astra dostanou stejné zadání', 'The Agents panel: Opus 5.6 and GPT-6.3 Astra get the same task'), 924, 788), t('Claude a ChatGPT na stejném úkolu', 'Claude and ChatGPT on the same task'), t('Spustíš až čtyři agenty vedle sebe, každého s jiným modelem a klidně ve vlastní kopii projektu. Porovnáš výsledky a vezmeš si ten lepší.', 'You run up to four agents side by side, each with a different model and, if you like, its own copy of the project. You compare the results and keep the better one.'))}
  ${feature('vec-prava', shot('zmeny', t('Panel Změny s řádky, které agent přidal a smazal', 'The Changes panel with lines the agent added and removed'), 924, 608), t('Každou změnu vidíš po řádcích', 'You see every change line by line'), t('Klikneš na řádek, připíšeš, co se ti nelíbí, a agent to dostane i s místem v souboru.', 'You click a line, write what you don’t like, and the agent gets it together with the place in the file.'))}
  ${feature('vec-siroka vec-druha', shot('vyuziti', t('Stránka Využití: který model teď pracuje a kolik zbývá z předplatného', 'The Usage page: which model works now and how much of your plan is left'), 1240, 1150), t('Víš, kdo pracuje a kolik zbývá', 'You know who works and how much is left'), t('Vidíš, který model je na řadě, kdo ho vystřídá a kdy se obnoví limit. Denní příděly appka hlídá za tebe.', 'You see which model is next, who takes over and when the limit resets. The app keeps track of the daily allowances for you.'))}
  <div class="vic"><h3>${t(`A mnohem víc. Celkem ${count.fun} funkcí, hlídá je ${count.tests} testů.`, `And much more. ${count.fun} features in total, watched by ${count.tests} test files.`)}</h3><ul>${more.map((m) => `<li>${m}</li>`).join('')}</ul></div>
</section>

<section class="srovnani" id="srovnani">
  <h2>${t('V čem je jiná, a co jí ještě chybí', 'How it differs, and what it still lacks')}</h2>
  <div class="posuv" tabindex="0" role="region" aria-label="${t('Srovnání', 'Comparison')}"><table><thead><tr><td></td><th scope="col">czek-ai</th><th scope="col">OpenCode</th><th scope="col">T3 Code</th></tr></thead><tbody>${table.map(([h, ...c]) => `<tr><th scope="row">${h}</th>${c.map((x) => `<td${x === none ? ' class="nic"' : ''}>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <p class="pozn">${t('Podle veřejné dokumentace obou projektů, 31. 12. 2026. OpenCode je zároveň motor, na kterém czek-ai běží.', 'According to the public documentation of both projects, 31 December 2026. OpenCode is also the engine czek-ai runs on.')}</p>
</section>

<section class="prace" id="prace">
  <div class="prace-hlava"><p class="cislo">${num(data.total)}</p><h2>${t(`commitů za ${data.span} dní. Každá čárka je jeden.`, `commits in ${data.span} days. Every stroke is one.`)}</h2>
    <p>${t(`Nejvíc jich přibylo ${new Date(data.best[0] + 'T12:00Z').toLocaleDateString('cs-CZ', { day: 'numeric', month: 'long', timeZone: 'UTC' })}: ${data.best[1]} za jediný den.`, `The most in one day: ${data.best[1]} on ${day(data.best[0])}.`)} ${t('Kód píšou modely, které dnes patří k nejsilnějším na světě: Claude, GPT Astra a Gemini v Antigravity. Zadání, zkoušení a rozhodnutí patří člověku.', 'The code is written by some of the strongest models in the world: Claude, GPT Astra and Gemini in Antigravity. The tasks, the testing and the decisions belong to a human.')}</p></div>
  <ul class="legenda"><li><i class="vz vz-c"></i><b>${num(data.who.c)}</b> ${t('podepsal Claude', 'signed by Claude')}</li><li><i class="vz vz-d"></i><b>${data.who.d}</b> ${t('Dot, ChatGPT s GPT Astra', 'Dot, ChatGPT with GPT Astra')}</li><li><i class="vz vz-s"></i><b>${data.who.s}</b> ${t('AI na domácím počítači', 'an AI on a home computer')}</li><li><i class="vz vz-n"></i><b>${num(data.who.n)}</b> ${t('bez podpisu modelu', 'without a model’s signature')}</li></ul>
  <ol class="carky">${tally}</ol>
  <div class="kdo"><div><h3>${t('Podpisy Claude podle modelu', 'Claude’s signatures by model')}</h3><ul class="modely">${models}</ul></div><p>${t('Codex a Antigravity ukládaly práci pod účtem autora, stejně jako část Claude. Jejich podíl proto z historie přesně spočítat nejde a schovává se v čárkách bez podpisu.', 'Codex and Antigravity saved their work under the author’s account, and so did part of Claude. Their share cannot be counted exactly from the history and hides in the unsigned strokes.')}</p></div>
</section>

<section class="stahnout" id="stahnout">
  <h2>${t('Vezmi si ji domů', 'Take it home')}</h2>
  <div class="stahnout-radek"><div>${dl(true)}<p>${t('Windows 10 nebo 11, 64bitové. Bez práv správce.', 'Windows 10 or 11, 64-bit. No administrator rights needed.')}</p><p><a data-portable href="${rel.portable.url}">${t('Přenosná verze', 'Portable version')}</a>, <a href="${REPO}/releases">${t('starší verze', 'older versions')}</a>, <a href="${REPO}">${t('zdrojový kód', 'source code')}</a></p></div>
  <ol><li>${t('Spusť instalátor. Windows ukáže modré okno, protože ještě není podepsaný: klikni na Další informace a Přesto spustit.', 'Run the installer. Windows shows a blue window because it is not signed yet: click More info and Run anyway.')}</li><li>${t('Při prvním startu si appka sama stáhne zbytek. Psát můžeš hned.', 'On the first start the app downloads the rest by itself. You can write right away.')}</li><li>${t('Průvodce ti pomůže založit klíče zdarma nebo přihlásit předplatné.', 'A guide helps you create free keys or sign in to your plan.')}</li></ol></div>
  <p class="alfa">${t('Je to alfa: mění se skoro každý den a občas něco nevyjde. Na důležitou práci si měj zálohu.', 'This is an alpha: it changes almost every day and sometimes something breaks. Keep a backup of important work.')}</p>
</section>
</main>
<footer><div>${mark()}<p>${t('czek-ai je nezávislý projekt pod licencí MIT. OpenCode, OmniRoute, FigCraft, Claude, ChatGPT, Codex, Gemini, Antigravity, T3 Code a další názvy a znaky patří svým vlastníkům. Žádný z nich czek-ai neprovozuje ani nepodporuje. Na projektu se nepodílí ani T3 Tools, Inc.; vzali jsme si z T3 Code jen předlohu rozvržení.', 'czek-ai is an independent project under the MIT licence. OpenCode, OmniRoute, FigCraft, Claude, ChatGPT, Codex, Gemini, Antigravity, T3 Code and other names and marks belong to their owners. None of them runs or endorses czek-ai. It is unofficial and not affiliated with T3 Tools, Inc.; we only took T3 Code as a model for the layout.')}</p></div>
  <nav aria-label="${t('Odkazy', 'Links')}"><a href="${REPO}/issues">${t('Nahlásit chybu', 'Report a problem')}</a><a href="${REPO}/blob/main/THIRD-PARTY-NOTICES.md">${t('Převzaté postupy a licence', 'Third-party notices')}</a><a href="${REPO}/blob/main/docs/FUNKCE.md">${t('Seznam všech funkcí', 'List of all features')}</a></nav></footer>
<script src="${up}app.js" defer></script>
</body>
</html>
`;
}
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'en'), { recursive: true });
for (const d of ['icons', 'img', 'fonts']) fs.cpSync(path.join(here, d), path.join(out, d), { recursive: true });
for (const f of ['style.css', 'app.js']) fs.copyFileSync(path.join(here, f), path.join(out, f));
const p = logo.paths(); fs.writeFileSync(path.join(out, 'icons', 'czek.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#1b1c1e"/><path fill="#fff" d="${p.letter}"/><path fill="#f2b632" d="${p.tick}"/></svg>`);
fs.writeFileSync(path.join(out, 'index.html'), page('cs')); fs.writeFileSync(path.join(out, 'en', 'index.html'), page('en')); fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('web →', out, count, 'služeb', online, 'index', Math.round(fs.statSync(path.join(out, 'index.html')).size / 1024) + ' kB');
