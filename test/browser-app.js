'use strict';
// Nástroj browser v okně desktopové appky (src/browserApp.js): skrytý Electron spustí malou Electron appku s nastraženými
// chybami (tlačítko v táhle okna, HTML5 drag, pointer drag), klikne, táhne, píše, fotí; po restartu appky se napojí znovu,
// zavřená appka po sobě nenechá proces ani dočasnou složku. TAURI_EXE=<kopie .exe Tauri appky> = i skutečné okno WebView2.
const { spawnSync } = require('child_process');
const path = require('path');
const r = spawnSync(require('electron'), [path.join(__dirname, 'browser-app-main.js')], { stdio: 'inherit', timeout: 240000, env: { ...process.env, ZDARMA_HIDDEN: '1', ELECTRON_ENABLE_LOGGING: '' } });
process.exit(r.status == null ? 1 : r.status);
