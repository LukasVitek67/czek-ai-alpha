// Návod na webu (/navod/, /en/guide/): stejné stránky, obrázky a značky jako nápověda v appce (src/help/topics.js, shots.json, img). Text se mění jen tam.
// Bez skriptu jsou všechny stránky pod sebou, web/navod.js ukazuje jednu a hledá.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), root = path.join(import.meta.dirname, '..'), { pages } = require('../src/help/topics.js'), shots = JSON.parse(fs.readFileSync(path.join(root, 'src/help/shots.json'), 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const guideCount = pages(false).pages.length;

/** Obrázky ve světlém motivu: img/navod/<stránka>.<jazyk>.webp */
export function guideImages(out) {
  const to = path.join(out, 'img/navod'), from = path.join(root, 'src/help/img'); fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) { const m = /^(.+\.(?:cs|en))\.light\.webp$/.exec(f); if (m) fs.copyFileSync(path.join(from, f), path.join(to, m[1] + '.webp')); }
}
export function guidePage(lang, { t, shell, dl }) {
  const en = lang === 'en', H = pages(en), S = shots[lang], up = en ? '../../' : '../', nb = (s) => esc(t(s, s)), kbd = (k) => `<span class="klavesy">${k.split(' ').map((x) => `<kbd>${esc(x)}</kbd>`).join('')}</span>`, of = (id) => H.pages.find((p) => p.id === id);
  const figure = (p, i) => { const s = S[p.id]; if (!s) return ''; const src = `${up}img/navod/${p.id}.${lang}.webp`;
    return `<div class="obrazek" style="--w:${s.w};--h:${s.h}"><img src="${src}" width="${s.w}" height="${s.h}" alt="${esc(p.title + ': ' + p.steps.map((x, n) => `${n + 1}. ${x}`).join(' '))}"${i ? ' loading="lazy"' : ''}>${s.marks.map((m, n) => `<i class="zn${m[2] * s.w < 4800 ? ' zn-mala' : ''}" data-zn="${n + 1}" aria-hidden="true" style="left:${m[0]}%;top:${m[1]}%;width:${m[2]}%;height:${m[3]}%"><b>${n + 1}</b></i>`).join('')}</div>`; };
  const body = H.pages.map((p, i) => `<article class="stranka" id="${p.id}" data-slova="${esc(p.words)}"><header><h2 tabindex="-1">${nb(p.title)}</h2><p>${nb(p.lead)}${p.keys ? ' ' + kbd(p.keys) : ''}</p></header>
      ${figure(p, i)}<div class="kroky">${p.steps.length ? `<ol>${p.steps.map((s, n) => `<li data-zn="${n + 1}"><b aria-hidden="true">${n + 1}</b><span>${nb(s)}</span></li>`).join('')}</ol>` : ''}${p.table.length ? `<table><tbody>${p.table.map(([k, x]) => `<tr><th scope="row">${kbd(k)}</th><td>${nb(x)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${p.tip ? `<p class="tip">${nb(p.tip)}</p>` : ''}${p.also.length ? `<p class="souvisi">${t('Souvisí:', 'Related:')} ${p.also.map((a) => `<a href="#${a}">${nb(of(a).title)}</a>`).join(', ')}</p>` : ''}</div></article>`).join('\n    ');
  const title = t('Návod k czek-ai', 'czek-ai guide');
  return shell({ kind: 'navod', title, desc: t(`${guideCount} krátkých obrázkových návodů: od prvního úkolu po local AI, prohlížeč a Git.`, `${guideCount} short picture guides: from the first task to local AI, the browser and Git.`), css: ['navod.css'], js: ['navod.js'], main: `<main id="obsah" class="navod"><div>
  <aside><h1>${t('Návod', 'Guide')}</h1><input type="search" placeholder="${t('Co potřebuješ?', 'What do you need?')}" aria-label="${t('Hledat v návodu', 'Search the guide')}" autocomplete="off" spellcheck="false" hidden>
    <details open><summary>${t('Všechny návody', 'All guides')}</summary><nav aria-label="${t('Návody', 'Guides')}">${H.sections.map((s) => `<section><h3>${nb(s.name)}</h3><ul>${H.pages.filter((p) => p.sec === s.id).map((p) => `<li><a href="#${p.id}">${nb(p.title)}</a></li>`).join('')}</ul></section>`).join('')}</nav></details><p class="nic" hidden>${t('Nic takového tu není.', 'Nothing like that here.')}</p></aside>
  <div class="stranky">
    ${body}
    <p class="listovat" hidden><button type="button" data-krok="-1">${t('Předchozí', 'Previous')}</button><button type="button" data-krok="1">${t('Další', 'Next')}</button></p>
  </div></div></main>` });
}
