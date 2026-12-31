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
  const shot = (name, alt, eager = false) => `<img class="snimek" data-obraz="${name}" src="${up}img/${name}.${lang}.webp" srcset="${up}img/${name}.${lang}.small.webp 840w, ${up}img/${name}.${lang}.webp 1680w" sizes="(min-width: 1000px) 62vw, 94vw" width="1680" height="1050" alt="${alt}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
  const dl = `<a class="tlacitko" data-setup href="${rel.setup.url}">${t('Stáhnout pro Windows', 'Download for Windows')}</a>`;

  // ---- graf propojení ----
  const node = (id, ic, name, role, href, cls = '') => `<${href ? `a href="${href}"` : 'div'} class="uzel ${cls}" data-n="${id}">${ic}<span><b>${name}</b><small>${role}</small></span></${href ? 'a' : 'div'}>`;
  const cluster = (id, name, role, icons) => `<div class="uzel skupina" data-n="${id}"><span><b>${name}</b><small>${role}</small></span><div class="ikony">${icons.map(([f, n]) => `<img src="${up}icons/${f}" alt="${n}" title="${n}" width="22" height="22" loading="lazy">`).join('')}</div></div>`;
  const graph = `<div class="graf" id="graf">
    <svg class="spoje" aria-hidden="true"></svg>
    <div class="ram"><span class="ram-stitek">${mark()}czek-ai</span></div>
    ${node('ty', '', t('Ty', 'You'), t('zadání', 'your task'), '', 'uzel-ty')}
    ${node('chat', icon('opencode.svg'), 'Chat', t('postavený na OpenCode', 'built on OpenCode'), 'https://opencode.ai')}
    ${node('prohlizec', icon('si-googlechrome.svg'), t('Prohlížeč', 'Browser'), t('vidí ho i agent', 'the agent sees it too'))}
    ${node('platno', icon('figcraft.png'), t('Plátno', 'Canvas'), 'FigCraft', 'https://github.com/storytold/figcraft')}
    ${node('soubory', icon('si-git.svg'), t('Soubory a Git', 'Files and Git'), t('změny a historie', 'changes and history'))}
    ${node('t3', '', 'T3 Code', t('předloha, není součástí', 'inspiration, not included'), 'https://github.com/pingdotgg/t3code', 'uzel-predloha')}
    ${node('agent', icon('opencode.svg'), t('Agent OpenCode', 'OpenCode agent'), t('píše a spouští kód', 'writes and runs code'), 'https://github.com/anomalyco/opencode', 'uzel-velky')}
    ${node('pojistky', mark(), t('Pojistky', 'Safeguards'), t('kontrolují práci agenta', 'check the agent’s work'), '', 'uzel-velky')}
    ${node('zavod', mark(), t('Závod modelů', 'Model race'), t('platí první odpověď', 'first answer counts'))}
    ${node('omni', icon('omniroute.svg'), 'OmniRoute', t('klíče a limity', 'keys and limits'), 'https://github.com/diegosouzapw/OmniRoute')}
    ${node('claude', icon('claude-agent.svg'), 'Claude Code', t('od Anthropicu', 'by Anthropic'), 'https://code.claude.com')}
    ${node('codex', icon('openai.svg'), 'Codex', t('od OpenAI', 'by OpenAI'), 'https://github.com/openai/codex')}
    ${node('agy', icon('si-googlegemini.svg'), 'Antigravity', t('od Googlu', 'by Google'), 'https://antigravity.google')}
    ${node('mistni', icon('si-ollama.svg'), t('Místní server', 'Local server'), 'Ollama, LM Studio, llama.cpp', 'https://ollama.com')}
    ${cluster('zdarma', t('Modely zdarma', 'Free models'), t(`${online} služeb`, `${online} services`), [['openrouter.svg', 'OpenRouter'], ['google.svg', 'Google AI Studio'], ['nvidia.svg', 'NVIDIA NIM'], ['groq.svg', 'Groq'], ['mistral.svg', 'Mistral'], ['huggingface.svg', 'Hugging Face'], ['zai.svg', 'Z.ai'], ['ovhcloud.svg', 'OVHcloud'], ['cerebras.svg', 'Cerebras'], ['cloudflare-workers-ai.svg', 'Cloudflare']])}
    ${cluster('predplatne', t('Tvoje předplatné', 'Your subscription'), 'Claude, ChatGPT, Google AI', [['claude-agent.svg', 'Claude'], ['openai.svg', 'ChatGPT'], ['si-googlegemini.svg', 'Gemini']])}
    ${node('pocitac', '', t('Model u tebe', 'Your own model'), t('ve tvém počítači', 'on your computer'))}
  </div>`;
  const modes = [
    ['zdarma', t('Modely zdarma', 'Free models'), t('Každý krok dostane víc modelů najednou a platí první dobrá odpověď.', 'Several models get each step at once and the first good answer counts.')],
    ['predplatne', t('Předplatné', 'Subscription'), t('Pracuje Claude Code, Codex nebo Antigravity v limitech tvého předplatného.', 'Claude Code, Codex or Antigravity works within the limits of your plan.')],
    ['pocitac', t('Vlastní model', 'Own model'), t('Pracuje model, který běží v tvém počítači.', 'The work is done by a model running on your computer.')],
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
  // tři sloupce: nejvýš 45 čárek na řádek, delší dny se rozdělí na stejně dlouhé řádky po celých pěticích
  const tally = data.days.map(([d, s]) => { const rows = [], per = s.length <= 45 ? 45 : Math.ceil(s.length / Math.ceil(s.length / 45) / 5) * 5; for (let i = 0; i < s.length; i += per) rows.push(strokes(s.slice(i, i + per))); return `<li><time datetime="${d}">${day(d)}</time><div>${rows.map(({ by, w }) => `<svg viewBox="0 0 ${w} 24" width="${Math.round(w * 0.68)}" height="16" aria-hidden="true">${Object.entries(by).map(([k, p]) => `<path class="car car-${k}" d="${p}"/>`).join('')}</svg>`).join('')}</div><b>${s.length}</b></li>`; }).join('');

  const features = [
    ['okno', t('Výsledek vedle chatu', 'The result next to the chat'), t('Klikni na prvek stránky a napiš, co s ním.', 'Click an element on the page and write what to do with it.'), t('czek-ai s otevřeným prohlížečem: vlevo zadání a odpověď agenta, vpravo web kavárny', 'czek-ai with the browser open: the task and the answer on the left, the cafe website on the right')],
    ['agenti', t('Víc modelů na jeden úkol', 'Several models on one task'), t('Každý má svou kopii projektu, ty vybereš nejlepší řešení.', 'Each has its own copy of the project and you pick the best result.'), t('Panel Agenti s vybraným modelem Opus 5.6 a GPT-6.3 Astra', 'The Agents panel with Opus 5.6 and GPT-6.3 Astra selected')],
    ['zmeny', t('Změny řádek po řádku', 'Changes line by line'), t('Připiš k řádku poznámku a agent ho opraví.', 'Add a note to a line and the agent fixes it.'), t('Panel Změny s přidanými a smazanými řádky', 'The Changes panel with added and removed lines')],
    ['git', t('Git bez příkazů', 'Git without commands'), t('Commity, větve i pull requesty v jednom panelu.', 'Commits, branches and pull requests in one panel.'), t('Panel Správa verzí se změněnými soubory', 'The Source control panel with changed files')],
    ['vyuziti', t('Kolik ti ještě zbývá', 'How much you have left'), t('Limity modelů i předplatného na jedné stránce.', 'Model and plan limits on one page.'), t('Stránka Využití s modely a zbytkem předplatného', 'The Usage page with models and the rest of the plan')],
  ];
  const fix = t('Řekneš si o opravu', 'You ask for a fix');
  const table = [
    [t('Co to je', 'What it is'), t('Agent, který píše kód', 'An agent that writes code'), t('Okno pro tvoje agenty', 'A window for your agents'), t('Agent i okno v jednom', 'The agent and the window in one')],
    [t('Co potřebuješ', 'What you need'), t('Model: pár je zdarma, jinak klíč nebo předplatné', 'A model: a few are free, otherwise a key or a plan'), t('Nainstalovaného agenta a účet', 'An installed agent and an account'), t('Jen instalátor, průvodce pomůže s klíči zdarma', 'Just the installer, a guide helps with free keys')],
    [t('Když dojde limit', 'When a limit runs out'), t('Vybereš jiný model', 'You choose another model'), t('Přepneš na jiného agenta', 'You switch to another agent'), t('U modelů zdarma převezme práci další', 'With free models, the next one takes over')],
    [t('Když se model splete', 'When a model gets it wrong'), fix, fix, t('Chyby hledá samo a vrací je k opravě', 'It looks for mistakes itself and sends them back')],
    [t('Kde běží', 'Where it runs'), 'Windows, macOS, Linux', t('Windows, macOS, Linux, telefon, web', 'Windows, macOS, Linux, phone, web'), t('Zatím jen Windows', 'Only Windows so far')],
  ];
  const guards = [
    t('Nepřepíše testy, které zakážeš měnit.', 'It won’t rewrite tests you forbid to change.'),
    t('Soubor musí nejdřív přečíst, pak ho smí přepsat.', 'It has to read a file before overwriting it.'),
    t('U opakované chyby dostane přesné hodnoty.', 'When an error keeps coming back, it gets the exact values.'),
    t('Hotový web czek-ai otevře a vyzkouší.', 'czek-ai opens a finished website and tries it.'),
  ];
  const title = t('czek-ai: AI agent pro tvoje projekty', 'czek-ai: an AI agent for your projects'), desc = t('Napiš, co chceš vytvořit nebo opravit, a czek-ai to udělá ve složce projektu. Zdarma, pro Windows.', 'Write what you want to create or fix and czek-ai does it in your project folder. Free, for Windows.');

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
<header class="lista"><div><a class="jmeno" href="#">${mark()}<span>czek-ai</span></a>
  <nav aria-label="${t('Na stránce', 'On this page')}"><a href="#slozeni">${t('Jak funguje', 'How it works')}</a><a href="#funkce">${t('Funkce', 'Features')}</a><a href="#srovnani">${t('Srovnání', 'Comparison')}</a><a href="#vyvoj">${t('Vývoj', 'Development')}</a></nav>
  <span class="lista-konec"><a href="${REPO}">GitHub</a><a href="${cs ? 'en/' : '../'}" lang="${cs ? 'en' : 'cs'}" hreflang="${cs ? 'en' : 'cs'}">${cs ? 'English' : 'Česky'}</a></span></div></header>
<main id="obsah">
<section class="uvod"><div>
  <div class="uvod-text"><h1>${t('AI agent pro tvoje projekty, i bez předplatného', 'An AI agent for your projects, no subscription needed')}</h1>
    <p>${t('Napiš, co chceš vytvořit nebo opravit. czek-ai to udělá přímo ve složce projektu.', 'Write what you want to create or fix. czek-ai does it right in your project folder.')}</p>
    ${dl}<small>${t('Verze', 'Version')} <span data-verze>${rel.version}</span> ${t('alfa', 'alpha')}, <span data-velikost>${Math.round(rel.setup.size / 1e6)} MB</span>, ${t('zdarma', 'free')}</small></div>
  ${shot('okno', features[0][3], true)}
</div></section>

<section class="slozeni" id="slozeni"><div>
  <h2>${t('Z čeho se czek-ai skládá', 'What czek-ai is made of')}</h2>
  <div class="cesta"><div class="volby" role="group" aria-label="${t('S čím má agent pracovat', 'What the agent should work with')}">${modes.map(([id, n], i) => `<button type="button" data-cesta="${id}" aria-pressed="${!i}">${n}</button>`).join('')}</div>
  <div class="popisy">${modes.map(([id, , p], i) => `<p data-popis="${id}"${i ? ' hidden' : ''}>${p}</p>`).join('')}</div></div>
  ${graph}
</div></section>

<section class="funkce" id="funkce"><div>
  <h2>${t('Co czek-ai umí', 'What czek-ai can do')}</h2>
  <div class="prohlidka">
    <div><div class="seznam" role="radiogroup" aria-label="${t('Vyber funkci', 'Choose a feature')}">${features.map(([id, h, p], i) => `<label><input type="radio" name="funkce" value="${id}"${i ? '' : ' checked'}><b>${h}</b><span>${p}</span></label>`).join('')}</div>
    <p class="dalsi"><a href="${REPO}/blob/main/docs/FUNKCE.md">${t(`Všech ${count.fun} funkcí na GitHubu`, `All ${count.fun} features on GitHub`)}</a></p></div>
    <div class="obrazy">${features.map(([id, , , alt]) => shot(id, alt)).join('')}</div>
  </div>
</div></section>

<section class="pojistky" id="pojistky"><div>
  <div class="hlava"><h2>${t('Zvládne to i slabší model', 'Even a weaker model can do it')}</h2><p>${t('Modely zdarma chybují častěji. czek-ai jejich práci kontroluje a chyby jim vrací k opravě.', 'Free models make more mistakes. czek-ai checks their work and sends mistakes back to be fixed.')}</p></div>
  <div class="zaznam-radek">
    <div class="zaznam"><h3>${t('Skutečný příklad', 'A real example')}</h3>
      <dl>
        <div><dt>${t('Zadání', 'Task')}</dt><dd>${t('Dokonči projekt. Testy neměň.', 'Finish the project. Don’t change the tests.')}</dd></div>
        <div><dt>Gemini</dt><dd>${t('Zkouší přepsat test:', 'Tries to rewrite a test:')} <code><del>q.current, 5</del> <ins>q.current, 4</ins></code></dd></div>
        <div class="my"><dt>czek-ai</dt><dd>${t('„Testy se nesmí měnit. Uprav kód.“', '“The tests must not be changed. Change the code.”')}</dd></div>
        <div><dt>Gemini</dt><dd>${t('„Prochází 13 z 15 testů.“', '“13 of 15 tests pass.”')}</dd></div>
      </dl>
      <p>${t('Bez pojistky test přepsal a ohlásil, že všechno prochází. Zkráceno, Gemini 3.1 Flash-Lite.', 'Without the safeguard it rewrote the test and said everything passes. Shortened, Gemini 3.1 Flash-Lite.')}</p>
    </div>
    <div class="hlidani"><h3>${t('Co hlídá', 'What it watches')}</h3><ul>${guards.map((g) => `<li>${g}</li>`).join('')}</ul></div>
  </div>
</div></section>

<section class="mereni"><div>
  <div><h2>${t('Stejná práce zhruba za polovinu času', 'The same work in about half the time')}</h2><p>${t('Verze 0.15.137 a 0.15.138 s modely zdarma. Tečka je jeden běh.', 'Versions 0.15.137 and 0.15.138 with free models. A dot is one run.')}</p></div>
  <div>${chart}</div>
</div></section>

<section class="srovnani" id="srovnani"><div>
  <h2>${t('Srovnání s OpenCode a T3 Code', 'Compared with OpenCode and T3 Code')}</h2>
  <div class="posuv" tabindex="0" role="region" aria-label="${t('Srovnání', 'Comparison')}"><table><thead><tr><td></td><th scope="col">OpenCode</th><th scope="col">T3 Code</th><th scope="col">czek-ai</th></tr></thead><tbody>${table.map(([h, ...c]) => `<tr><th scope="row">${h}</th>${c.map((x, i) => `<td data-app="${['OpenCode', 'T3 Code', 'czek-ai'][i]}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <p class="pozn">${t('Podle dokumentace z 31. prosince 2026.', 'According to the documentation from 31 December 2026.')}</p>
</div></section>

<section class="vyvoj" id="vyvoj"><div>
  <div class="hlava"><h2><span>${num(data.total)}</span> ${t(`commitů za ${data.span} dní`, `commits in ${data.span} days`)}</h2><p>${t('Kód píšou Claude Opus, GPT Astra a Gemini. Zadává a zkouší ho člověk.', 'The code is written by Claude Opus, GPT Astra and Gemini. A human assigns and tests it.')}</p></div>
  <ul class="legenda"><li>${t('Čárka je commit:', 'A stroke is a commit:')}</li><li><i class="vz vz-c"></i>${num(data.who.c)} ${t('podepsal Claude', 'signed by Claude')}</li><li><i class="vz vz-d"></i>${data.who.d} ${t('Dot, agent v ChatGPT', 'by Dot, the agent in ChatGPT')}</li><li><i class="vz vz-s"></i>${data.who.s} ${t('AI na domácím počítači', 'by an AI on a home computer')}</li><li><i class="vz vz-n"></i>${num(data.who.n)} ${t('bez podpisu modelu', 'without a model’s signature')}</li></ul>
  <ol class="carky">${tally}</ol>
  <p class="pozn">${t('Codex a Antigravity ukládaly práci pod účtem autora, proto je bez podpisu.', 'Codex and Antigravity saved their work under the author’s account, so it is unsigned.')}</p>
</div></section>

<section class="stahnout" id="stahnout"><div>
  <div><h2>${t('Stáhnout czek-ai', 'Download czek-ai')}</h2>${dl}<p><a data-portable href="${rel.portable.url}">${t('Bez instalace', 'Without installation')}</a>, <a href="${REPO}/releases">${t('starší verze', 'older versions')}</a>, <a href="${REPO}">${t('zdrojový kód', 'source code')}</a></p></div>
  <div><p>${t('Windows 10 nebo 11, bez práv správce.', 'Windows 10 or 11, no administrator rights.')}</p><p>${t('Windows ukáže varování, soubor zatím není podepsaný. Klikni na <b>Další informace</b> a <b>Přesto spustit</b>.', 'Windows shows a warning because the file is not signed yet. Click <b>More info</b> and <b>Run anyway</b>.')}</p><p>${t('Je to alfa, důležité projekty si zálohuj.', 'It is an alpha, so back up important projects.')}</p></div>
</div></section>
</main>
<footer><div><p>${t('Nezávislý projekt pod licencí MIT. Názvy a znaky patří svým vlastníkům, kteří czek-ai neprovozují ani nepodporují. S T3 Tools, Inc. není nijak spojené.', 'An independent project under the MIT licence. Names and marks belong to their owners, who neither run nor endorse czek-ai. Not affiliated with T3 Tools, Inc.')}</p>
  <nav aria-label="${t('Odkazy', 'Links')}"><a href="${REPO}/issues">${t('Nahlásit chybu', 'Report a problem')}</a><a href="${REPO}/blob/main/THIRD-PARTY-NOTICES.md">${t('Použité projekty a licence', 'Projects used and licences')}</a></nav></div></footer>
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
