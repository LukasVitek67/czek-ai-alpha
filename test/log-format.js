// IT 95 (focus #1 soudu IT 94): logLine double-space bug – prázdný argument v logLine dělal dvě mezery.
// Test reprodukuje OBĚ formáty na přesných produkčních argumentech:
//   starý join(' ') (main.js před IT 95) → „… 45 s  →" dvě mezery,
//   nový formatLogLine (src/logFormat.js) → jedna mezera; striktní regex sedí jen na nový formát,
//   TRIGGER test/app-blank.js (\s* tolerance) sedí na oba → replikové testy zůstávají zelené.
'use strict';
const assert = require('assert');
const { formatLogLine } = require('../src/logFormat');

// Přesná implementace main.js před IT 95 (reprodukce starého formátu):
const oldFormat = (parts) => parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ');

let n = 0;
const ok = (name) => { n++; console.log(`  OK ${name}`); };

// 1) Eskalační řádek main.js (recoverBlank → restart): why = „prázdná stránka 45 s" (renderácké auto),
//    frozen=false → '' argument, reloadDidntHelp=true. Přesné argumenty jako v produkci:
const esc = ['[opencode] prázdné okno →', 'prázdná stránka 45 s', '', '→ reload předtím nepomohl → restart serveru'];
const oldEsc = oldFormat(esc);
assert.ok(oldEsc.includes('45 s  →'), 'starý formát musí mít dvě mezery (reprodukce bugu)');
ok('starý formát: dvě mezery před → (reprodukce bugu)');
const newEsc = formatLogLine(esc);
assert.ok(!newEsc.includes('  '), 'nový formát: žádné dvě mezery');
assert.strictEqual(newEsc, '[opencode] prázdné okno → prázdná stránka 45 s → reload předtím nepomohl → restart serveru');
ok('nový formát: jedna mezera, bajtově správný řádek');

// 2) Stejný řádek jako ho loguje appka: starý ↔ committnutý log IT 89 run-1 („…60 s (OmniRoute nedostupný?)  → reload…").
const esc89 = ['[opencode] prázdné okno →', 'hlídač stránky: stránka bez výběru modelu 60 s (OmniRoute nedostupný?)', '', '→ reload předtím nepomohl → restart serveru'];
assert.ok(oldFormat(esc89).includes('nedostupný?)  →'), 'řádek z committnutého logu reprodukován');
ok('committnutý log řádek reprodukován (dvě mezery ve starém formátu)');

// 3) TRIGGER test/app-blank.js (/prázdné okno → prázdná stránka \d+ s\s*→.*/) sedí na OBĚ formáty:
const TRIGGER = /prázdné okno → prázdná stránka \d+ s\s*→.*/;
assert.ok(TRIGGER.test(oldEsc) && TRIGGER.test(newEsc), 'TRIGGER matchuje starý i nový formát → test zůstává zelený');
ok('TRIGGER (\\s*) matchuje oba formáty – zpětná kompatibilita');

// 4) Striktní single-space regex (což by byl TRIGGER bez tolerance) sedí JEN na nový formát:
const STRICT = /prázdné okno → prázdná stránka \d+ s →.*/;
assert.ok(!STRICT.test(oldEsc) && STRICT.test(newEsc), 'striktní regex distinguuje formáty');
ok('striktní regex: starý false, nový true → fix doložitelný');

// 5) Busy větev main.js („ale běží relace → bez obnovy"): blocks===1 → '' před label → dvě mezery.
const busy = ['[opencode] prázdné okno, ale běží relace → bez obnovy', 'prázdná stránka 25 s', '', '(model čeká na odpověď/povolení: 1×)'];
assert.ok(oldFormat(busy).includes('25 s  (model'), 'busy větev: bug reprodukován');
assert.ok(!formatLogLine(busy).includes('  '), 'busy větev: po fixu žádné dvě mezery');
ok('busy větev (IT 62/72): stejný bug, stejný fix');

// 6) Okraje a ostatní argumenty:
assert.strictEqual(formatLogLine(['a', '']), 'a', 'trailování "" nezanechá mezeru na konci');
assert.strictEqual(formatLogLine(['a', undefined, null, 'b']), 'a b', 'undefined/null se vynechají');
assert.strictEqual(formatLogLine(['a', { n: 1 }]), 'a {"n":1}', 'non-string → JSON (jako dřív)');
ok('hrany: ""/undefined/null pryč, objekty JSON');

// 7) Regrese: řádky BEZ prázdných argumentů jsou bajtově identické se starým formátem:
const noEmpty = ['[opencode] did-fail-load', -102, 'ERR_ABORTED', 'http://x/'];
assert.strictEqual(formatLogLine(noEmpty), oldFormat(noEmpty), 'řádky bez prázdných argů se nemění');
ok('řádky bez prázdných argumentů identické (žádná jiná změna chování)');

console.log(`log-format OK (${n} kontrol)`);