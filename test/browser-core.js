'use strict';
// Prohlížeč czek-ai (src/browserMain.js + src/browserCdp.js) ve skrytém Electronu proti místní SPA: open, snapshot s refy,
// act (fill/click) s rozdílem a novými požadavky, síť + tvar JSON, screenshot, konzole, eval (i nekonečná smyčka),
// skripty + sourcemapa + hledání + pretty, listenery, breakpoint XHR/text + scope + eval v rámci, cache, detekce
// Cloudflare výzvy, blok file:. Dočasná data (userData + projekt), žádné okno.
const { spawnSync } = require('child_process');
const path = require('path');
const electron = require('electron'); // cesta k binárce
const r = spawnSync(electron, [path.join(__dirname, 'browser-core-main.js')], { stdio: 'inherit', timeout: 300000, env: { ...process.env, ZDARMA_HIDDEN: '1', ELECTRON_ENABLE_LOGGING: '' } });
process.exit(r.status == null ? 1 : r.status);
