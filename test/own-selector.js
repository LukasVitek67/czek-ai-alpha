// Drift OWN selektoru (focus #2 soudu IT 99): OWN = „vlastní prvky czek-ai", které detekce „prázdná
// stránka" musí přehlédnout – jinak hlídač hlavního procesu (20 s, src/main.js OC_TEXT_PROBE_JS) a
// renderácké empty() (45 s, src/ocPreload.js initBlankWatch) měří jiný stav stránky (přesně choroba IT 98:
// own prvky na stránce relace = „zdravá" → obnova až auto v 45 s).
// Preload je sandboxed (require jen 'electron' – pollCadence precedent, test/poll-cadence.js) → sdílený
// modul do preloadu nejde, OWN tak zůstává doslovná kopie ve dvou souborech. Tenhle test duplicitu hlídá:
//   1) bajtová shoda obou literalů s kanonickým OWN níže,
//   2) preload tetapě requireuje jen 'electron' (SDÍLENÝ modul tam prostě nejde → duplicita je nutná),
//   3) pokrytí: každý own atribut, který preload renderuje, je buď v OWN, nebo ve schválené výjimce
//      (prvek, který na stránce relace není viditelný/neverší text – odůvodnění u EXCEPTIONS).
//   node test/own-selector.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Kanonický OWN – prvky, které NESMÍ počítat jako text stránky relace. Držet synchronně v obou souborech.
const OWN = 'script,style,noscript,[data-czek-blank],[data-czek-video],[data-czek-upgrade],[data-czek-teacher],[data-czek-br],[data-czek-br-btn],[data-czek-hdr],[data-czek-wait],[data-czek-menu-btn],[data-czek-status],[data-zdarma-active],[data-czek-fc],[data-czek-fc-btn],[data-czek-brainstorm],[data-czek-workspace],[data-czek-ctx-usage],dialog[data-czek-cpe]';

// Schválené výjimky – preload atribut sice renderuje, ale na stránce relace OWN pokrytí nepotřebuje:
// - data-czek-presets: výběr presetu jen na /new-session (isNew() v initPresets); na stránce relace host odstraněn.
// OWN nově pokrývá i [data-czek-hdr], [data-czek-br], [data-czek-br-btn] (IT 100): slot v hlavičce
//   OpenCode a dok/checkbox Prohlížeče nesou viditelný text (tlačítka ←/↻/×, „Prohlížeč") – dřív je
//   probe/empty počítaly jako obsah stránky (falešná „zdravá" na vyprázdněné stránce s otevřeným dokem).
// - data-czek-totals / data-czek-keys-btn / data-czek-popup-bar: uvnitř panelu Limity / vyskakovací
//   nabídky modelů (dropdown) – na vyprázdněné stránce relace není otevřený/viditelný.
// Přidej sem nový atribut S ODŮVODNĚNÍM, proč na stránce relace nevadí – ne jen proto, že test rudne.
// - data-czek-result: řádek nad polem promptu, bez pole (prázdná stránka) se nevykreslí.
// - data-czek-trust: otázka před otevřením cizí složky. Stránka na odpověď čeká schválně, nesmí se brát jako prázdná.
// - data-czek-auto, data-czek-auto-btn: uvnitř zprávy v chatu, na prázdné stránce žádná není.
// - data-czek-ph, data-czek-welcome, data-czek-welcome-host, data-czek-welcome-main, data-czek-title-lift: jen značky na prvcích OpenCode, vlastní text nemají.
// - data-czek-welcome-panel: úvod nového chatu, je součástí obsahu stránky; data-czek-terminal: tlačítko v liště
//   dolního panelu; data-czek-activity: souhrn kroků v chatu. Na prázdné stránce nic z toho není.
// - data-czek-program: tlačítko uvnitř slotu [data-czek-hdr], ten v OWN je; data-czek-program-note: hláška na 9 s po jeho stisku.
const EXCEPTIONS = new Set(['data-czek-program', 'data-czek-program-note', 'data-czek-presets', 'data-czek-totals', 'data-czek-keys-btn', 'data-czek-popup-bar', 'data-czek-result', 'data-czek-trust', 'data-czek-auto', 'data-czek-auto-btn',
  'data-czek-ph', 'data-czek-welcome', 'data-czek-welcome-host', 'data-czek-welcome-main', 'data-czek-title-lift', 'data-czek-welcome-panel', 'data-czek-terminal', 'data-czek-activity']);

const srcDir = path.join(__dirname, '..', 'src');
const mainSrc = fs.readFileSync(path.join(srcDir, 'main.js'), 'utf8');
const preloadSrc = fs.readFileSync(path.join(srcDir, 'ocPreload.js'), 'utf8');

// 1) Obě literalní kopie = bajtově OWN
const mainOwn = mainSrc.match(/const OWN = '([^']+)'/);
const preloadOwn = preloadSrc.match(/const OWN = '([^']+)'/);
assert.ok(mainOwn, 'src/main.js: OWN literal v OC_TEXT_PROBE_JS nenalezen');
assert.ok(preloadOwn, 'src/ocPreload.js: OWN literal v initBlankWatch nenalezen');
assert.strictEqual(mainOwn[1], OWN, `src/main.js OWN se liší od kanonického OWN (drift!): ${mainOwn[1]}`);
assert.strictEqual(preloadOwn[1], OWN, `src/ocPreload.js OWN se liší od kanonického OWN (drift!): ${preloadOwn[1]}`);

// 2) Sandboxed preloady require jen 'electron' (own modul tam nejde → duplicita OWN je nutná)
for (const f of fs.readdirSync(srcDir).filter((f) => /[pP]reload\.js$/.test(f))) {
  const bad = [...fs.readFileSync(path.join(srcDir, f), 'utf8').matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)]
    .map((m) => m[1]).filter((m) => m !== 'electron');
  assert.deepStrictEqual(bad, [], `${f}: sandboxed preload may only require electron`);
}

// 3) Pokrytí: každý own atribut z preloadu je v OWN nebo ve schválené výjimce
const rendered = [...preloadSrc.matchAll(/setAttribute\('(data-czek-[a-z-]+)'/g)].map((m) => m[1]);
for (const a of new Set(rendered)) {
  const inOwn = OWN.includes(`[${a}]`) || OWN.includes(`dialog[${a}]`);
  assert.ok(inOwn || EXCEPTIONS.has(a),
    `preload renderuje [${a}], ale OWN ho nezná a není ve výjimkách → probe (20 s) a empty (45 s) budou měřit jiný stav. Přidej do OWN nebo schválenou výjimku s odůvodněním.`);
}

console.log(`own-selector OK: OWN bajtově identical v main.js i ocPreload.js, preload sandboxed (jen electron), ${new Set(rendered).size} own atributů preload pokryto (${EXCEPTIONS.size} schválených výjimek)`);
