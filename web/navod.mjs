// Návod na webu (/navod/, /en/guide/): stejné stránky, obrázky a značky jako nápověda v appce (src/help/topics.js, shots.json, img). Text se mění jen tam.
// Jen úvodní stránka (co czek-ai vůbec je) je psaná tady: v appce ji nikdo nepotřebuje.
// Bez skriptu jsou všechny stránky pod sebou, web/navod.js ukazuje jednu a hledá.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), root = path.join(import.meta.dirname, '..'), { pages } = require('../src/help/topics.js'), shots = JSON.parse(fs.readFileSync(path.join(root, 'src/help/shots.json'), 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const guideCount = pages(false).pages.length;

/** Obrázky v tmavém motivu: img/navod/<stránka>.<jazyk>.webp */
export function guideImages(out) {
  const to = path.join(out, 'img/navod'), from = path.join(root, 'src/help/img'); fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) { const m = /^(.+\.(?:cs|en))\.dark\.webp$/.exec(f); if (m) fs.copyFileSync(path.join(from, f), path.join(to, m[1] + '.webp')); }
}
export function guidePage(lang, { t, shell, dl, online }) {
  const en = lang === 'en', H = pages(en), S = shots[lang], up = en ? '../../' : '../', nb = (s) => esc(t(s, s)), kbd = (k) => `<span class="klavesy">${k.split(' ').map((x) => `<kbd>${esc(x)}</kbd>`).join('')}</span>`, of = (id) => H.pages.find((p) => p.id === id);
  const marks = (l, w) => l.map((m, n) => `<i class="zn${m[2] * w < 4800 ? ' zn-mala' : ''}" data-zn="${n + 1}" aria-hidden="true" style="left:${m[0]}%;top:${m[1]}%;width:${m[2]}%;height:${m[3]}%"><b>${n + 1}</b></i>`).join(''), list = (l) => `<ol>${l.map((s, n) => `<li data-zn="${n + 1}"><b aria-hidden="true">${n + 1}</b><span>${nb(s)}</span></li>`).join('')}</ol>`;
  const figure = (p, i) => { const s = S[p.id]; if (!s) return ''; const src = `${up}img/navod/${p.id}.${lang}.webp`;
    return `<div class="obrazek" style="--w:${s.w};--h:${s.h}"><img src="${src}" width="${s.w}" height="${s.h}" alt="${esc(p.title + ': ' + p.steps.map((x, n) => `${n + 1}. ${x}`).join(' '))}" loading="lazy">${marks(s.marks, s.w)}</div>`; };
  const INTRO = 'co-je-czek-ai', introName = t('Co je czek-ai', 'What czek-ai is'), does = [t('Napíšeš obyčejnou větou, co chceš.', 'You write what you want in plain words.'), t('Agent projde projekt a upraví soubory.', 'The agent reads the project and edits the files.'), t('Výsledek vidíš hned vedle a ukážeš na něm, co změnit.', 'The result is right next to it. Point at what to change.'), t('Pracuje model, který si vybereš.', 'The model you pick does the work.')];
  const intro = `<article class="stranka uvodni" id="${INTRO}" data-slova="${t('o čem to je vysvětlení agent harness k čemu slouží začátek úvod', 'about explanation agent harness what for start intro')}"><header><h2 tabindex="-1">${introName}</h2><p>${t('Program pro Windows, ve kterém AI pracuje přímo ve tvých souborech.', 'A Windows program where AI works right in your files.')}</p></header>
      <div class="obrazek" style="--w:1680;--h:1050"><img src="${up}img/okno.${lang}.webp" srcset="${up}img/okno.${lang}.small.webp 840w, ${up}img/okno.${lang}.webp 1680w" sizes="(min-width: 1080px) 46vw, 94vw" width="1680" height="1050" alt="${esc(does.map((x, n) => `${n + 1}. ${x}`).join(' '))}">${marks([[1.9, 8.9, 52.5, 6.3], [1.9, 50.9, 52.5, 4.5], [56.9, 23.2, 39, 74.5], [12.9, 89, 6.3, 4.2]], 700)}</div>
      <div class="kroky">${list(does)}<p class="tip">${t('Chat na webu ti odpoví textem. <span class="vcelku">czek-ai</span> soubory samo vytvoří, program spustí a výsledek zkontroluje.', 'A web chat answers with text. <span class="vcelku">czek-ai</span> creates the files itself, runs the program and checks the result.')}</p></div>
      <div class="uvod-dily">
        <section><h3>${t('Co s ním uděláš', 'What you can do with it')}</h3><ul>${[t('postavíš web, hru nebo program', 'build a website, a game or a program'), t('opravíš chybu v hotovém projektu', 'fix a bug in an existing project'), t('necháš si vysvětlit cizí kód', 'have someone else’s code explained'), t('navrhneš obrazovku na plátně', 'design a screen on the canvas')].map((x) => `<li>${x}</li>`).join('')}</ul></section>
        <section><h3>${t('Odkud se bere AI', 'Where the AI comes from')}</h3><ul><li><a href="#keys">${t('open modely', 'open models')}</a> ${t(`z ${online} služeb, stačí bezplatné klíče`, `from ${online} services, free keys are enough`)}</li><li><a href="#plans">Claude, ChatGPT ${t('a', 'and')} Gemini</a> ${t('na předplatné, které už máš', 'on the plan you already have')}</li><li><a href="#local">local model</a> ${t('ve tvém počítači, nic neodchází ven', 'on your computer, nothing leaves it')}</li></ul></section>
        <section><h3>${t('Proč ne jen samotný model', 'Why not just a model')}</h3><p>${t('Model jen píše text. Harness kolem něj mu dává nástroje, hlídá smyčky, kontroluje kód a po limitu předá práci dalšímu.', 'A model only writes text. The harness around it gives it tools, stops loops, checks the code and hands the work over after a limit.')} <a href="../${en ? 'comparison' : 'srovnani'}/">${t('Srovnání', 'Comparison')}</a></p></section>
      </div>
      <p class="uvod-start">${dl}<a href="#first-chat">${t('Jak zadat první úkol', 'How to give the first task')}</a><small>${t('Windows 11, bez práv správce. Alfa: projekty si zálohuj.', 'Windows 11, no administrator rights. Alpha: back up your projects.')}</small></p></article>`;
  const body = H.pages.map((p, i) => `<article class="stranka" id="${p.id}" data-slova="${esc(p.words)}"><header><h2 tabindex="-1">${nb(p.title)}</h2><p>${nb(p.lead)}${p.keys ? ' ' + kbd(p.keys) : ''}</p></header>
      ${figure(p, i)}<div class="kroky">${p.steps.length ? list(p.steps) : ''}${p.table.length ? `<table><tbody>${p.table.map(([k, x]) => `<tr><th scope="row">${kbd(k)}</th><td>${nb(x)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${p.tip ? `<p class="tip">${nb(p.tip)}</p>` : ''}${p.also.length ? `<p class="souvisi">${t('Souvisí:', 'Related:')} ${p.also.map((a) => `<a href="#${a}">${nb(of(a).title)}</a>`).join(', ')}</p>` : ''}</div></article>`).join('\n    ');
  const title = t('Návod k czek-ai', 'czek-ai guide');
  return shell({ kind: 'navod', title, desc: t(`${guideCount} krátkých obrázkových návodů: od prvního úkolu po local AI, prohlížeč a Git.`, `${guideCount} short picture guides: from the first task to local AI, the browser and Git.`), css: ['navod.css'], js: ['navod.js'], dark: true, main: `<main id="obsah" class="navod"><div>
  <aside><h1>${t('Návod', 'Guide')}</h1><input type="search" placeholder="${t('Co potřebuješ?', 'What do you need?')}" aria-label="${t('Hledat v návodu', 'Search the guide')}" autocomplete="off" spellcheck="false" hidden>
    <details open><summary>${t('Všechny návody', 'All guides')}</summary><nav aria-label="${t('Návody', 'Guides')}"><section><ul><li><a href="#${INTRO}">${introName}</a></li></ul></section>${H.sections.map((s) => `<section><h3>${nb(s.name)}</h3><ul>${H.pages.filter((p) => p.sec === s.id).map((p) => `<li><a href="#${p.id}">${nb(p.title)}</a></li>`).join('')}</ul></section>`).join('')}</nav></details><p class="nic" hidden>${t('Nic takového tu není.', 'Nothing like that here.')}</p></aside>
  <div class="stranky">
    ${intro}
    ${body}
    <p class="listovat" hidden><button type="button" data-krok="-1">${t('Předchozí', 'Previous')}</button><button type="button" data-krok="1">${t('Další', 'Next')}</button></p>
  </div></div></main>` });
}
