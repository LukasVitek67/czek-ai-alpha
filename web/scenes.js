// Snímky celého okna pro web (web/build.mjs). Ukázkový projekt a vymyšlené účty jako v nápovědě, nic skutečného.
//   OPENCODE_BIN=<opencode> node tools/help-shots.js --scenes web/scenes.js --size 1120x700 --raw <složka> [--lang cs|en] [--theme dark|light]
'use strict';
const fs = require('fs'), path = require('path');
const list = require('../tools/help-scenes'), { q, has, RAIL, PANEL, S, panel, noSide } = list.kit, of = (id) => list.find((s) => s.id === id);
const full = 'new DOMRect(0,0,innerWidth,innerHeight)', scene = (id, go, more = {}) => ({ ...more, id, go, clip: full, marks: [] }), as = (id, from, more) => scene(id, of(from).go, { again: of(from).again, done: of(from).done, h: of(from).h, ...more });
// v seznamu agentů vybrat Claude a Codex
const pick = (n, re) => `(()=>{const s=[...${PANEL}.querySelectorAll('select')].filter(e=>[...e.options].some(o=>${re}.test(o.text)))[${n}];if(!s)return false;s.value=[...s.options].find(o=>${re}.test(o.text)).value;s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`;
// web kavárny, na kterém agent v ukázce pracuje; fotka je volná (CC0)
const cafe = (x) => {
  const t = x.tx, line = (a, b) => `<li><span>${a}</span><b>${b} ${t('CZK', 'Kč')}</b></li>`;
  fs.copyFileSync(path.join(__dirname, 'demo', 'interier.jpg'), path.join(x.cwd, 'interier.jpg'));
  fs.writeFileSync(path.join(x.cwd, 'index.html'), `<!doctype html><html lang="${t('en', 'cs')}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${t('Bridge Cafe', 'Kavárna U Mostu')}</title><link rel="stylesheet" href="style.css"><img src="interier.jpg" alt=""><main><h1>${t('Bridge Cafe', 'Kavárna U Mostu')}</h1><p>${t('Coffee by the river, open every day from 8 to 20.', 'Káva u řeky, otevřeno každý den od 8 do 20.')}</p><div><section><h2>${t('Menu', 'Nabídka')}</h2><ul>${line('Espresso', 59)}${line('Cappuccino', 75)}${line('Flat white', 85)}</ul></section><section><h2>${t('Contact', 'Kontakt')}</h2><p>${t('12 River Street', 'Nábřežní 12')}<br>${t('Next to the old bridge', 'Hned vedle starého mostu')}</p></section></div></main>`);
  fs.writeFileSync(path.join(x.cwd, 'style.css'), `*{box-sizing:border-box;margin:0}body{background:#fbf6ee;color:#2a1c12;font:17px/1.5 Georgia,serif}img{display:block;width:100%;height:38vh;object-fit:cover}main{padding:22px 28px}h1{font-size:40px;line-height:1.05;color:#8a3b1f;margin-bottom:8px}main>p{margin-bottom:16px}div{display:grid;grid-template-columns:3fr 2fr;gap:36px}h2{font-size:21px;margin-bottom:8px}ul{list-style:none;padding:0}li{display:flex;justify-content:space-between;border-top:1px solid #dccdb8;padding:7px 0}`);
};
// všechny obrazovky bez levého panelu, ať je text čitelný i zmenšený
module.exports = [
  scene('predplatne', async (x) => { await of('plans').go(x); const w = q(S + ' [data-agent="codex"] [role=switch]'); if (await x.ev(`${w}?.getAttribute('aria-checked')`) === 'false') await x.click(w); await x.until(`${w}?.getAttribute('aria-checked')==='true'`, 'Codex zapnutý'); }),
  as('vyuziti', 'usage'),
  // Lokální AI v nainstalovaném stavu: v testovacím profilu stačí prázdné soubory, nic se nestahuje ani nespouští
  scene('local', async (x) => { const d = path.join(x.rep.ud, 'local-ai', 'strata', '0.1.85'); fs.mkdirSync(path.join(d, 'python'), { recursive: true }); fs.writeFileSync(path.join(d, 'python', 'python.exe'), ''); fs.writeFileSync(path.join(d, 'strata.py'), ''); await of('local').go(x); await x.until(`/Qwen4/.test(${q(S)}?.textContent)`, 'nastavení modelu', 20); }),
  scene('agenti', async (x) => { await noSide(x); await of('agents').go(x); await x.until(`[...${PANEL}.querySelectorAll('select option')].some(o=>/GPT/.test(o.text))`, 'Codex v seznamu', 60); await x.ev(pick(0, '/Opus/')); await x.wait(400); await x.ev(pick(1, '/GPT/')); await x.wait(500); }),
  scene('zmeny', async (x) => { await panel('diff')(x); await x.until(`!!${PANEL}.querySelector('.cw-line')`, 'změny'); await noSide(x); await x.wait(500); }),
  scene('git', async (x) => { await of('git').go(x); await noSide(x); await x.wait(500); }),
  scene('okno', async (x) => { cafe(x); await noSide(x); await of('browser').go(x); await x.wait(900); }),
];
