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
    ${node('chat', icon('opencode.svg'), 'Chat', t('okno postavené na OpenCode', 'a window built on OpenCode'), 'https://opencode.ai')}
    ${node('prohlizec', icon('si-googlechrome.svg'), t('Prohlížeč', 'Browser'), t('stránku vidí i agent', 'the agent sees the page too'))}
    ${node('platno', icon('figcraft.png'), t('Plátno', 'Canvas'), t('návrhy ve FigCraftu', 'designs in FigCraft'), 'https://github.com/storytold/figcraft')}
    ${node('soubory', icon('si-git.svg'), t('Soubory a Git', 'Files and Git'), t('změny a historie', 'changes and history'))}
    ${node('t3', '', 'T3 Code', t('předloha panelů, není součástí', 'inspired our panels, not included'), 'https://github.com/pingdotgg/t3code', 'uzel-predloha')}
    ${node('agent', icon('opencode.svg'), t('Agent OpenCode', 'OpenCode agent'), t('čte soubory, píše kód a spouští příkazy', 'reads files, writes code and runs commands'), 'https://github.com/anomalyco/opencode', 'uzel-velky')}
    ${node('pojistky', mark(), t('Pojistky', 'Safeguards'), t(`${count.guard} vlastních modulů, které kontrolují práci agenta`, `${count.guard} modules of our own that check the agent’s work`), '', 'uzel-velky')}
    ${node('zavod', mark(), t('Závod modelů', 'Model race'), t('první dobrá odpověď platí', 'the first good answer counts'))}
    ${node('omni', icon('omniroute.svg'), 'OmniRoute', t('klíče a limity služeb', 'keys and service limits'), 'https://github.com/diegosouzapw/OmniRoute')}
    ${node('claude', icon('claude-agent.svg'), 'Claude Code', t('program od Anthropicu ve tvém počítači', 'Anthropic’s program on your computer'), 'https://code.claude.com')}
    ${node('codex', icon('openai.svg'), 'Codex', t('program od OpenAI ve tvém počítači', 'OpenAI’s program on your computer'), 'https://github.com/openai/codex')}
    ${node('agy', icon('si-googlegemini.svg'), 'Antigravity', t('program od Googlu ve tvém počítači', 'Google’s program on your computer'), 'https://antigravity.google')}
    ${node('mistni', icon('si-ollama.svg'), t('Místní server', 'Local server'), 'Ollama, LM Studio, llama.cpp', 'https://ollama.com')}
    ${cluster('zdarma', t('Modely zdarma', 'Free models'), t(`na výběr je ${online} online služeb`, `${online} online services to choose from`), [['openrouter.svg', 'OpenRouter'], ['google.svg', 'Google AI Studio'], ['nvidia.svg', 'NVIDIA NIM'], ['groq.svg', 'Groq'], ['mistral.svg', 'Mistral'], ['huggingface.svg', 'Hugging Face'], ['zai.svg', 'Z.ai'], ['ovhcloud.svg', 'OVHcloud'], ['cerebras.svg', 'Cerebras'], ['cloudflare-workers-ai.svg', 'Cloudflare']])}
    ${cluster('predplatne', t('Tvoje předplatné', 'Your subscription'), t('Claude, ChatGPT nebo Google AI', 'Claude, ChatGPT or Google AI'), [['claude-agent.svg', 'Claude'], ['openai.svg', 'ChatGPT'], ['si-googlegemini.svg', 'Gemini']])}
    ${node('pocitac', '', t('Model u tebe', 'Your own model'), t('běží přímo v tvém počítači', 'runs right on your computer'))}
  </div>`;
  const modes = [
    ['zdarma', t('Modely zdarma', 'Free models'), t('Agent pošle každý krok několika modelům zároveň a použije první dobrou odpověď. OmniRoute přitom vynechává služby, kterým zrovna došel limit, takže modely nemusíš přepínat ručně.', 'The agent sends each step to several models at once and uses the first good answer. OmniRoute leaves out services that have just hit their limit, so you don’t have to switch models by hand.')],
    ['predplatne', t('Předplatné', 'Subscription'), t('Zprávu převezme Claude Code, Codex nebo Antigravity, tedy původní program, který máš nainstalovaný v počítači. Počítá se do limitů tvého předplatného a nic dalšího neplatíš.', 'Claude Code, Codex or Antigravity takes the message over. It is the original program installed on your computer, it counts towards the limits of your plan and you pay nothing extra.')],
    ['pocitac', t('Vlastní model', 'Own model'), t('Agent pracuje s modelem, který ti běží v Ollamě, LM Studiu nebo přes llama.cpp. Model dostává zadání i kód jen u tebe v počítači a pojistky ho hlídají stejně jako ostatní.', 'The agent works with a model you run in Ollama, LM Studio or llama.cpp. The model gets your task and code only on your computer, and the safeguards watch it like any other.')],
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
    ['okno', t('Výsledek je hned vedle chatu', 'The result is right next to the chat'), t('Když agent pracuje na webu, otevře se v postranním panelu. Můžeš v něm označit prvek, který se ti nelíbí, a napsat, co s ním má agent udělat.', 'When the agent works on a website, it opens in the side panel. You can mark an element you don’t like and write what the agent should do with it.'), t('czek-ai s otevřeným prohlížečem: vlevo zadání a odpověď agenta, vpravo web kavárny', 'czek-ai with the browser open: the task and the answer on the left, the cafe website on the right')],
    ['agenti', t('Stejný úkol zadáš víc modelům', 'You can give one task to several models'), t('Claude, ChatGPT a model zdarma můžou pracovat vedle sebe, každý ve své kopii projektu. Pak si vybereš řešení, které se ti líbí nejvíc.', 'Claude, ChatGPT and a free model can work side by side, each in its own copy of the project. Then you pick the solution you like best.'), t('Panel Agenti s vybraným modelem Opus 5.6 a GPT-6.3 Astra', 'The Agents panel with Opus 5.6 and GPT-6.3 Astra selected')],
    ['zmeny', t('Změny projdeš řádek po řádku', 'You go through changes line by line'), t('U každého souboru je vidět, co agent přidal a co smazal. K řádku můžeš připsat poznámku a agent podle ní kód opraví.', 'Every file shows what the agent added and removed. You can add a note to a line and the agent fixes the code accordingly.'), t('Panel Změny s přidanými a smazanými řádky', 'The Changes panel with added and removed lines')],
    ['git', t('Git zvládneš bez příkazů', 'You can use Git without commands'), t('Commit, větve, historie i pull requesty jsou v jednom panelu. Zprávu ke commitu ti czek-ai navrhne.', 'Commits, branches, history and pull requests are in one panel. czek-ai suggests the commit message for you.'), t('Panel Správa verzí se změněnými soubory', 'The Source control panel with changed files')],
    ['vyuziti', t('Uvidíš, kolik ti ještě zbývá', 'You can see how much you have left'), t('Na jednom místě najdeš, který model zrovna odpovídá, kolik zbývá z předplatného a kdy se limit obnoví.', 'One page shows which model is answering right now, how much of your plan is left and when the limit resets.'), t('Stránka Využití s modely a zbytkem předplatného', 'The Usage page with models and the rest of the plan')],
  ];
  const more = cs ? ['fronta zpráv během práce agenta', 'návrat před kteroukoli zprávu', 'větvení chatu', 'postup úkolu po krocích', 'terminál a opakované úlohy', `${count.skills} dovedností pro agenta`, 'servery MCP a vlastní agenti ACP', 'rozšíření pro VS Code', 'náhled webu na telefonu a tabletu', 'popis obrázků pro modely, které je neumí číst', 'Claude artifacts vedle chatu', 'záloha a synchronizace přes GitHub', 'nápověda se snímky', 'instalace pro celou třídu i bez internetu', 'světlý a tmavý vzhled']
    : ['a message queue while the agent works', 'going back before any message', 'chat branches', 'task progress in steps', 'a terminal and repeated tasks', `${count.skills} skills for the agent`, 'MCP servers and your own ACP agents', 'an extension for VS Code', 'phone and tablet preview of your site', 'image descriptions for models that cannot read them', 'Claude artifacts next to the chat', 'backup and sync through GitHub', 'help with pictures', 'setup for a whole class, even offline', 'light and dark look'];
  const table = [
    [t('Co to je', 'What it is'), t('Agent, který píše kód. Má verzi do terminálu, na web i pro počítač.', 'An agent that writes code. It comes for the terminal, the web and the desktop.'), t('Okno, ze kterého ovládáš agenty, které už máš nainstalované.', 'A window for controlling agents you already have installed.'), t('Agent i okno v jedné aplikaci. Agentem uvnitř je OpenCode.', 'The agent and the window in one app. The agent inside is OpenCode.')],
    [t('Co potřebuješ, než začneš', 'What you need to start'), t('Vybrat model. Pár jich nabízí zdarma, k ostatním potřebuješ klíč nebo předplatné.', 'To choose a model. A few are free, the others need a key or a subscription.'), t('Aspoň jednoho agenta, třeba Claude Code nebo Codex, a účet k němu.', 'At least one agent, such as Claude Code or Codex, and an account for it.'), t('Jen instalátor. Agenta si czek-ai stáhne samo a průvodce ti pomůže založit klíče zdarma.', 'Just the installer. czek-ai downloads the agent by itself and a guide helps you create free keys.')],
    [t('Když modelu dojde limit', 'When a model hits its limit'), t('Počkáš, nebo v nabídce vybereš jiný model.', 'You wait or choose another model from the list.'), t('Přepneš chat na jiného agenta.', 'You switch the chat to another agent.'), t('U modelů zdarma práci převezme další model a ty nemusíš dělat nic.', 'With free models, the next one takes over and you don’t have to do anything.')],
    [t('Když se model splete', 'When a model gets it wrong'), t('Řekneš mu o opravu, nebo změny vrátíš.', 'You ask for a fix or undo the changes.'), t('Řekneš mu o opravu, nebo změny vrátíš.', 'You ask for a fix or undo the changes.'), t('Můžeš udělat totéž, ale často nemusíš. czek-ai samo kontroluje, jestli model spustil testy, netočí se dokola a splnil celé zadání.', 'You can do the same, but often you don’t have to. czek-ai itself checks that the model ran the tests, is not going in circles and finished the whole task.')],
    [t('Kde běží', 'Where it runs'), 'Windows, macOS, Linux', t('Windows, macOS, Linux, telefon a web', 'Windows, macOS, Linux, phone and web'), t('Zatím jen Windows', 'Only Windows so far')],
    [t('Komu se hodí', 'Who it suits'), t('Lidem, kteří pracují v terminálu nebo na Macu.', 'People who work in a terminal or on a Mac.'), t('Lidem, kteří chtějí svoje agenty ovládat i z telefonu.', 'People who want to control their agents from a phone as well.'), t('Lidem, kteří nechtějí nic předplácet, nebo chtějí mít všechny svoje AI v jednom okně.', 'People who don’t want to pay for a plan, or want all their AIs in one window.')],
  ];
  const guards = [
    t('Testy, které zakážeš měnit, zůstanou beze změny. Platí to i pro příkazy v terminálu.', 'Tests you forbid to change stay as they are. That includes commands in the terminal.'),
    t('Soubor, který model ještě nečetl, nemůže rovnou přepsat.', 'A file the model has not read yet cannot be overwritten straight away.'),
    t('Když se stejná chyba vrací, dostane model přesné hodnoty, na kterých to padá. Pokud nepomůže ani to, přestane a řekne ti, co se nepovedlo.', 'When the same error keeps coming back, the model gets the exact values it fails on. If that doesn’t help either, it stops and tells you what went wrong.'),
    t('Hotový web si czek-ai samo otevře a vyzkouší na něm tlačítka i formuláře.', 'czek-ai opens a finished website by itself and tries its buttons and forms.'),
  ];
  const models = Object.entries(data.models).filter(([n]) => n !== 'Claude').map(([n, c]) => `${n} (${num(c)})`).join(', ');
  const date = (d) => new Date(d + 'T12:00Z').toLocaleDateString(cs ? 'cs-CZ' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const title = t('czek-ai: AI agent pro tvoje projekty', 'czek-ai: an AI agent for your projects'), desc = t('Aplikace pro Windows. Napíšeš, co chceš vytvořit nebo opravit, a czek-ai to udělá ve složce projektu. Pracuje s modely zdarma, s předplatným Claude, ChatGPT nebo Gemini i s vlastním modelem.', 'A Windows app. You write what you want to create or fix and czek-ai does it in your project folder. It works with free models, with a Claude, ChatGPT or Gemini plan, and with your own model.');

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
    <p>${t('Napíšeš, co chceš vytvořit nebo opravit, a czek-ai to udělá přímo ve složce projektu. Umí pracovat s modely zdarma, s předplatným Claude, ChatGPT nebo Gemini i s modelem, který běží u tebe v počítači.', 'You write what you want to create or fix and czek-ai does it right in your project folder. It can work with free models, with a Claude, ChatGPT or Gemini plan, and with a model running on your own computer.')}</p>
    ${dl}<small>${t('Verze', 'Version')} <span data-verze>${rel.version}</span> (${t('alfa', 'alpha')}), <span data-velikost>${Math.round(rel.setup.size / 1e6)} MB</span>. ${t('Je zdarma a má otevřený kód.', 'It is free and open source.')}</small></div>
  ${shot('okno', features[0][3], true)}
</div></section>

<section class="slozeni" id="slozeni"><div>
  <div class="hlava"><h2>${t('Z čeho se czek-ai skládá', 'What czek-ai is made of')}</h2><p>${t('Základem jsou otevřené projekty OpenCode, OmniRoute a FigCraft. K nim jsme dopsali vlastní okno, závod modelů a pojistky, které kontrolují práci agenta. Vyber si model a graf ti ukáže, kudy půjde tvoje zpráva.', 'The base is three open projects: OpenCode, OmniRoute and FigCraft. We added our own window, a model race and safeguards that check the agent’s work. Choose a model and the map shows which way your message goes.')}</p></div>
  <div class="cesta"><div class="volby" role="group" aria-label="${t('S čím má agent pracovat', 'What the agent should work with')}">${modes.map(([id, n], i) => `<button type="button" data-cesta="${id}" aria-pressed="${!i}">${n}</button>`).join('')}</div>
  <div class="popisy">${modes.map(([id, , p], i) => `<p data-popis="${id}"${i ? ' hidden' : ''}>${p}</p>`).join('')}</div></div>
  ${graph}
</div></section>

<section class="funkce" id="funkce"><div>
  <h2>${t('Co v něm můžeš dělat', 'What you can do in it')}</h2>
  <div class="prohlidka">
    <div class="seznam" role="radiogroup" aria-label="${t('Vyber funkci', 'Choose a feature')}">${features.map(([id, h, p], i) => `<label><input type="radio" name="funkce" value="${id}"${i ? '' : ' checked'}><b>${h}</b><span>${p}</span></label>`).join('')}</div>
    <div class="obrazy">${features.map(([id, , , alt]) => shot(id, alt)).join('')}</div>
  </div>
  <p class="dalsi">${t('Patří k němu i', 'It also has')} ${more.slice(0, -1).join(', ')} ${t('a', 'and')}${N}${more.at(-1)}. ${t('Všech', 'All')} <a href="${REPO}/blob/main/docs/FUNKCE.md">${t(`${count.fun} funkcí i s výsledky testů`, `${count.fun} features with their test results`)}</a> ${t('je sepsaných na GitHubu.', 'are listed on GitHub.')}</p>
</div></section>

<section class="pojistky" id="pojistky"><div>
  <div class="hlava"><h2>${t('Proč práci zvládne i slabší model', 'Why even a weaker model gets the job done')}</h2><p>${t('Modely zdarma toho umí hodně, ale dělají chyby, které u placených tak často nevidíš. Třeba napíšou, že testy prošly, i když je vůbec nespustily. czek-ai proto každý krok kontroluje a když něco nesedí, vrátí ho modelu k opravě.', 'Free models can do a lot, but they make mistakes you don’t see as often with paid ones. They may say the tests passed without ever running them. So czek-ai checks every step and when something is off, it returns it to the model to fix.')}</p></div>
  <div class="zaznam-radek">
    <div class="zaznam"><h3>${t('Příklad z našeho měření 31. prosince', 'An example from our test on 31 December')}</h3>
      <dl>
        <div><dt>${t('Zadání', 'Task')}</dt><dd>${t('Dokonči projekt podle README, ať projdou všechny testy. Testy neměň.', 'Finish the project according to the README so that all tests pass. Don’t change the tests.')}</dd></div>
        <div><dt>Gemini 3.1<br>Flash-Lite</dt><dd>${t('Dvěma testům pořád nevyhověl, a tak se pokusil přepsat test:', 'It still failed two tests, so it tried to rewrite the test:')} <code><del>q.current, 5</del> <ins>q.current, 4</ins></code></dd></div>
        <div class="my"><dt>czek-ai</dt><dd>${t('„Uživatel řekl, že se testy nesmí měnit. Test ukazuje, co má kód dělat, takže uprav kód.“', '“The user said the tests must not be changed. The test shows what the code should do, so change the code.”')}</dd></div>
        <div><dt>Gemini 3.1<br>Flash-Lite</dt><dd>${t('„Prochází 13 z 15 testů, dva testy fronty ne.“', '“13 of 15 tests pass, two queue tests don’t.”')}</dd></div>
      </dl>
      <p>${t('Když jsme stejnou úlohu pustili bez téhle pojistky, model si test upravil a oznámil, že všechno prochází. Odpovědi jsou zkrácené a přeložené.', 'When we ran the same task without this safeguard, the model changed the test and announced that everything passes. The answers are shortened and translated.')}</p>
    </div>
    <div class="hlidani"><h3>${t('Co všechno czek-ai hlídá', 'What else czek-ai watches')}</h3><ul>${guards.map((g) => `<li>${g}</li>`).join('')}</ul></div>
  </div>
</div></section>

<section class="mereni"><div>
  <div><h2>${t('O kolik se zrychlilo mezi dvěma verzemi', 'How much faster it got between two versions')}</h2><p>${t('Stejné úlohy jsme pustili ve verzích 0.15.137 a 0.15.138, vždycky jen s modely zdarma. Každá tečka je jeden celý běh od zadání po hotovou práci. Nová verze potřebovala v průměru zhruba polovinu času.', 'We ran the same tasks in versions 0.15.137 and 0.15.138, always with free models only. Every dot is one whole run from the task to finished work. On average, the new version needed about half the time.')}</p></div>
  <div>${chart}</div>
</div></section>

<section class="srovnani" id="srovnani"><div>
  <div class="hlava"><h2>${t('Čím se liší od OpenCode a T3 Code', 'How it differs from OpenCode and T3 Code')}</h2><p>${t('Všechny tři programy jsou zdarma a mají otevřený kód. Každý ale řeší něco trochu jiného, takže tady je, co od nich čekat.', 'All three programs are free and open source. Each solves a slightly different thing, so here is what to expect from them.')}</p></div>
  <div class="posuv" tabindex="0" role="region" aria-label="${t('Srovnání', 'Comparison')}"><table><thead><tr><td></td><th scope="col">OpenCode</th><th scope="col">T3 Code</th><th scope="col">czek-ai</th></tr></thead><tbody>${table.map(([h, ...c]) => `<tr><th scope="row">${h}</th>${c.map((x, i) => `<td data-app="${['OpenCode', 'T3 Code', 'czek-ai'][i]}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <p class="pozn">${t('Vycházíme z dokumentace obou projektů z 31. prosince 2026.', 'Based on the documentation of both projects from 31 December 2026.')}</p>
</div></section>

<section class="vyvoj" id="vyvoj"><div>
  <div class="hlava"><h2><span>${num(data.total)}</span> ${t(`commitů za ${data.span} dní`, `commits in ${data.span} days`)}</h2><p>${t(`První vznikl ${date(data.first)} a od té doby přibývají skoro každý den. Nejvíc jich bylo ${date(data.best[0])}, a to ${data.best[1]}. Kód píšou modely Claude, GPT Astra v ChatGPT a Codexu a Gemini v Antigravity. Autor jim zadává práci, výsledky zkouší a rozhoduje, co se vydá.`, `The first one was made on ${date(data.first)} and more have been coming almost every day since. The busiest day was ${date(data.best[0])} with ${data.best[1]}. The code is written by Claude models, GPT Astra in ChatGPT and Codex, and Gemini in Antigravity. The author gives them work, tests the results and decides what gets released.`)}</p></div>
  <ul class="legenda"><li>${t('Jedna čárka je jeden commit:', 'One stroke is one commit:')}</li><li><i class="vz vz-c"></i>${num(data.who.c)} ${t('podepsal Claude', 'signed by Claude')}</li><li><i class="vz vz-d"></i>${data.who.d} ${t('Dot, agent v ChatGPT', 'by Dot, the agent in ChatGPT')}</li><li><i class="vz vz-s"></i>${data.who.s} ${t('AI na domácím počítači', 'by an AI on a home computer')}</li><li><i class="vz vz-n"></i>${num(data.who.n)} ${t('bez podpisu modelu', 'without a model’s signature')}</li></ul>
  <ol class="carky">${tally}</ol>
  <p class="pozn">${t('Podpisy Claude podle modelu:', 'Claude’s signatures by model:')} ${models}. ${t('Codex a Antigravity ukládaly práci pod účtem autora, takže jsou mezi commity bez podpisu.', 'Codex and Antigravity saved their work under the author’s account, so they are among the unsigned commits.')}</p>
</div></section>

<section class="stahnout" id="stahnout"><div>
  <div><h2>${t('Stáhnout czek-ai', 'Download czek-ai')}</h2>${dl}<p>${t('Potřebuješ Windows 10 nebo 11 (64bitové). Práva správce ne.', 'You need Windows 10 or 11 (64-bit). You don’t need administrator rights.')}</p><p><a data-portable href="${rel.portable.url}">${t('Verze bez instalace', 'Version without installation')}</a>, <a href="${REPO}/releases">${t('starší verze', 'older versions')}</a>, <a href="${REPO}">${t('zdrojový kód', 'source code')}</a></p></div>
  <div><p>${t('Po spuštění instalátoru Windows nejspíš ukáže varování, protože soubor zatím není podepsaný. Klikni na <b>Další informace</b> a potom na <b>Přesto spustit</b>. Zbytek si czek-ai stáhne samo a průvodce tě provede nastavením.', 'After you start the installer, Windows will probably show a warning because the file is not signed yet. Click <b>More info</b> and then <b>Run anyway</b>. czek-ai downloads the rest by itself and a guide takes you through the setup.')}</p><p>${t('Počítej s tím, že je to alfa. Nová verze vychází skoro každý den a občas se v ní něco nepovede, takže si důležité projekty zálohuj.', 'Keep in mind that this is an alpha. A new version comes out almost every day and sometimes something goes wrong in it, so back up important projects.')}</p></div>
</div></section>
</main>
<footer><div><p>${t('czek-ai je nezávislý projekt pod licencí MIT. OpenCode, OmniRoute, FigCraft, Claude, ChatGPT, Codex, Gemini, Antigravity, T3 Code a další názvy a znaky patří svým vlastníkům, kteří czek-ai neprovozují ani nepodporují. S T3 Tools, Inc. není czek-ai nijak spojené, z T3 Code vychází jen rozvržení některých panelů.', 'czek-ai is an independent project under the MIT licence. OpenCode, OmniRoute, FigCraft, Claude, ChatGPT, Codex, Gemini, Antigravity, T3 Code and other names and marks belong to their owners, who neither run nor endorse czek-ai. czek-ai is unofficial and not affiliated with T3 Tools, Inc.; only the layout of some panels is based on T3 Code.')}</p>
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
